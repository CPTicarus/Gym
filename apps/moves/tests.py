from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from apps.branding.models import GymBranding

from apps.workouts.models import DailyExercise, WarmupExercise, WorkoutDay, WorkoutDayExercise, WorkoutPlan

from .models import Move, MoveMedia

User = get_user_model()


def make_user(role, username):
    return User.objects.create_user(
        username=username, password="pass-1234-long", role=role, national_id=f"{abs(hash(username)) % 10**10:010d}"
    )


class MoveLibraryTests(APITestCase):
    def test_whole_library_in_one_request(self):
        """The library page and the plan builder both filter the whole list
        in the browser; the page used to show only the first 20."""
        Move.objects.bulk_create(Move(name=f"move {n}") for n in range(35))
        member = User.objects.create_user(
            username="member", password="pass-1234-long", role=User.Role.MEMBER, national_id="0000000001"
        )
        self.client.force_authenticate(member)
        self.assertEqual(len(self.client.get("/api/moves/").data["results"]), 20)
        everything = self.client.get("/api/moves/?page_size=1000").data
        self.assertEqual((len(everything["results"]), everything["next"]), (35, None))


class MoveEditAndDeleteTests(APITestCase):
    """Trainers and admins edit and remove moves. A move that a workout plan
    still uses is refused with the plans named, not a 500."""

    def setUp(self):
        self.client.force_authenticate(make_user(User.Role.TRAINER, "coach"))
        self.move = Move.objects.create(name="Bench press")
        self.url = f"/api/moves/{self.move.pk}/"

    def test_trainer_edits_a_move(self):
        response = self.client.patch(self.url, {"name": "Incline bench", "category": "chest"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.move.refresh_from_db()
        self.assertEqual((self.move.name, self.move.category), ("Incline bench", "chest"))

    def test_an_unused_move_goes_with_its_media(self):
        MoveMedia.objects.create(move=self.move, external_url="https://example.com/bench")
        self.assertEqual(self.client.delete(self.url).status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Move.objects.filter(pk=self.move.pk).exists())
        self.assertFalse(MoveMedia.objects.exists())

    def test_a_move_in_use_is_refused_and_the_plans_named(self):
        push = WorkoutPlan.objects.create(name="Push")
        pull = WorkoutPlan.objects.create(name="Pull")
        WorkoutPlan.objects.create(name="Legs")  # doesn't use it
        WarmupExercise.objects.create(plan=push, move=self.move)
        day = WorkoutDay.objects.create(plan=pull, name="Day 1")
        WorkoutDayExercise.objects.create(day=day, move=self.move)
        DailyExercise.objects.create(plan=pull, move=self.move)

        response = self.client.delete(self.url)
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(response.data["plans"], ["Pull", "Push"])  # each once, by name
        self.assertTrue(Move.objects.filter(pk=self.move.pk).exists())

    def test_admins_can_too_but_members_and_accounting_cannot(self):
        for role, name in ((User.Role.MEMBER, "member"), (User.Role.ACCOUNTING, "desk")):
            self.client.force_authenticate(make_user(role, name))
            self.assertEqual(self.client.patch(self.url, {"name": "x"}).status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(self.client.delete(self.url).status_code, status.HTTP_403_FORBIDDEN)
        self.client.force_authenticate(make_user(User.Role.ADMIN, "boss"))
        self.assertEqual(self.client.delete(self.url).status_code, status.HTTP_204_NO_CONTENT)


class MoveMediaAccessTests(APITestCase):
    def setUp(self):
        media_root = TemporaryDirectory()
        self.addCleanup(media_root.cleanup)
        self.enterContext(self.settings(MEDIA_ROOT=media_root.name))
        move_uploads = Path(media_root.name) / "moves"
        move_uploads.mkdir()
        (move_uploads / "existing.mp4").write_bytes(b"0123456789")
        self.member = make_user(User.Role.MEMBER, "member")
        self.move = Move.objects.create(name="Bench press")
        self.media = MoveMedia.objects.create(move=self.move, file="moves/existing.mp4")
        self.move_url = f"/api/moves/{self.move.pk}/"
        self.media_url = f"{self.move_url}media/{self.media.pk}/"
        self.file_url = f"{self.media_url}file/"

    def test_existing_upload_and_ranges_require_authentication(self):
        self.assertEqual(self.client.get(self.file_url).status_code, status.HTTP_401_UNAUTHORIZED)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {AccessToken.for_user(self.member)}")
        self.assertEqual(self.client.get(self.move_url).data["media"][0]["file"], f"http://testserver{self.file_url}")
        self.assertEqual(self.client.get(self.media_url).data["file"], f"http://testserver{self.file_url}")

        response = self.client.get(self.file_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response["Accept-Ranges"], "bytes")
        self.assertEqual(response["Content-Type"], "video/mp4")
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(b"".join(response.streaming_content), b"0123456789")

        for byte_range, content_range, expected in (
            ("bytes=4-7", "bytes 4-7/10", b"4567"),
            ("bytes=8-", "bytes 8-9/10", b"89"),
            ("bytes=-3", "bytes 7-9/10", b"789"),
        ):
            with self.subTest(byte_range=byte_range):
                response = self.client.get(self.file_url, HTTP_RANGE=byte_range)
                self.assertEqual(response.status_code, status.HTTP_206_PARTIAL_CONTENT)
                self.assertEqual(response["Content-Range"], content_range)
                self.assertEqual(response["Content-Length"], str(len(expected)))
                self.assertEqual(b"".join(response.streaming_content), expected)

        unsatisfiable = self.client.get(self.file_url, HTTP_RANGE="bytes=10-")
        self.assertEqual(unsatisfiable.status_code, status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE)
        self.assertEqual(unsatisfiable["Content-Range"], "bytes */10")
        self.assertEqual(self.client.head(self.file_url)["Content-Length"], "10")
        self.assertEqual(self.client.get("/media/moves/existing.mp4").status_code, status.HTTP_404_NOT_FOUND)

    def test_open_member_session_rechecks_policy_for_catalog_and_file(self):
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.get("/api/moves/").status_code, status.HTTP_200_OK)
        GymBranding.objects.create(pk=1, allow_unpaid_feature_access=False)

        for url in ("/api/moves/", self.move_url, f"{self.move_url}media/", self.media_url, self.file_url):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertEqual(response.status_code, status.HTTP_402_PAYMENT_REQUIRED)
                self.assertEqual(response.data["code"], "membership_payment_required")

        self.client.force_authenticate(make_user(User.Role.ACCOUNTING, "desk"))
        response = self.client.get(self.file_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response.close()

    def test_file_belongs_to_the_requested_move(self):
        self.client.force_authenticate(self.member)
        other = Move.objects.create(name="Squat")
        other_url = f"/api/moves/{other.pk}/media/{self.media.pk}/file/"
        self.assertEqual(self.client.get(other_url).status_code, status.HTTP_404_NOT_FOUND)
