from io import BytesIO
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from PIL import Image
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from apps.chat.models import ChatAttachment, ChatMessage, ChatReadState
from apps.diet.models import Food

from .models import BodyMeasurement, BodyPhoto, BodyPhotoExample, HealthCondition, User


class MemberFeatureAccessTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.trainer = User.objects.create(
            username="trainer", national_id="0000000001", role=User.Role.TRAINER,
        )
        cls.member = User.objects.create(
            username="member", national_id="0000000002", trainer=cls.trainer,
        )
        cls.other_trainer = User.objects.create(
            username="other-trainer", national_id="0000000003", role=User.Role.TRAINER,
        )
        cls.admin = User.objects.create(
            username="admin", national_id="0000000004", role=User.Role.ADMIN,
        )
        cls.accounting = User.objects.create(
            username="accounting", national_id="0000000005", role=User.Role.ACCOUNTING,
        )
        cls.food = Food.objects.create(name="Egg")
        cls.measurement = BodyMeasurement.objects.create(user=cls.member, weight_kg=72)
        cls.condition = HealthCondition.objects.create(
            user=cls.member, condition=HealthCondition.Condition.KNEE_PAIN,
        )
        cls.message = ChatMessage.objects.create(
            member=cls.member, trainer=cls.trainer, sender=cls.trainer, text="Hello",
        )

    def setUp(self):
        storage = FileSystemStorage(location=self.enterContext(TemporaryDirectory()))
        for model, field_name in ((BodyPhoto, "image"), (BodyPhotoExample, "image"), (ChatAttachment, "file")):
            self.enterContext(patch.object(model._meta.get_field(field_name), "storage", storage))

        buffer = BytesIO()
        Image.new("RGB", (4, 4), "white").save(buffer, format="PNG")
        self.photo_bytes = buffer.getvalue()

        photo = BodyPhoto.objects.create(
            user=self.member, pose=BodyPhoto.Pose.FRONT, image=ContentFile(self.photo_bytes, name="photo.png"),
        )
        example = BodyPhotoExample.objects.create(
            uploaded_by=self.trainer, pose=BodyPhoto.Pose.FRONT,
            image=ContentFile(self.photo_bytes, name="example.png"),
        )
        attachment = ChatAttachment.objects.create(
            message=self.message, file=ContentFile(self.photo_bytes, name="attachment.png"),
            name="attachment.png", content_type="image/png", size=len(self.photo_bytes),
        )
        self.body_file = reverse("body-photo-file", args=[photo.pk])
        self.example_file = reverse("body-photo-example-file", args=[example.pk])
        self.attachment_file = reverse("chat-attachment-file", args=[attachment.pk])
        self.thread = reverse("chat-messages", args=[self.trainer.pk])
        self.measurement_detail = reverse("measurement-detail", args=[self.measurement.pk])
        self.condition_detail = reverse("health-condition-detail", args=[self.condition.pk])
        self.body_urls = [
            reverse("measurement-list"), self.measurement_detail,
            reverse("health-condition-list"), self.condition_detail,
            reverse("body-photo-list"), reverse("body-photo-detail", args=[photo.pk]), self.body_file,
            reverse("body-photo-example-list"), reverse("body-photo-example-detail", args=[example.pk]),
            self.example_file,
        ]
        self.gated_urls = [
            reverse("food-list"), reverse("food-detail", args=[self.food.pk]),
            reverse("chat-conversations"), reverse("chat-unread"), self.thread, self.attachment_file,
        ]
        token = RefreshToken.for_user(self.member).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    def set_unpaid_feature_access(self, enabled):
        admin = APIClient()
        admin.force_authenticate(self.admin)
        response = admin.patch(
            reverse("gym-membership-policy"), {"allow_unpaid_feature_access": enabled}, format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)

    def assert_access_status(self, urls, expected):
        for url in urls:
            with self.subTest(url=url, expected=expected):
                response = self.client.get(url)
                self.assertEqual(response.status_code, expected)
                if expected == 402:
                    self.assertEqual(response.data["code"], "membership_payment_required")
                if response.streaming:
                    self.assertEqual(response["Cache-Control"], "private, no-store")
                    self.assertEqual(b"".join(response.streaming_content), self.photo_bytes)

    def test_existing_token_follows_policy_and_front_desk_renewal(self):
        self.assert_access_status(self.gated_urls, 200)
        self.set_unpaid_feature_access(False)
        self.assert_access_status(self.gated_urls, 402)
        self.assert_access_status(self.body_urls, 200)
        self.set_unpaid_feature_access(True)
        self.assert_access_status(self.gated_urls, 200)

        self.set_unpaid_feature_access(False)
        front_desk = APIClient()
        front_desk.force_authenticate(self.accounting)
        response = front_desk.post(reverse("user-extend-membership", args=[self.member.pk]), {"days": 30})
        self.assertEqual(response.status_code, 200, response.data)
        self.assert_access_status(self.gated_urls, 200)

    def test_restricted_member_can_write_own_body_records(self):
        self.set_unpaid_feature_access(False)
        measurement = self.client.patch(self.measurement_detail, {"weight_kg": 80}, format="json")
        self.assertEqual(measurement.status_code, 200)
        self.measurement.refresh_from_db()
        self.assertEqual(self.measurement.weight_kg, 80)

        condition = self.client.delete(self.condition_detail)
        self.assertEqual(condition.status_code, 204)
        self.assertFalse(HealthCondition.objects.filter(pk=self.condition.pk).exists())

        photo = self.client.post(
            reverse("body-photo-list"),
            {"pose": "extra", "image": SimpleUploadedFile("extra.png", self.photo_bytes, "image/png")},
            format="multipart",
        )
        self.assertEqual(photo.status_code, 201)
        self.assertEqual(self.client.delete(reverse("body-photo-detail", args=[photo.data["id"]])).status_code, 204)
        self.assertEqual(self.client.post(reverse("body-photo-example-list")).status_code, 403)

    def test_restricted_member_cannot_write_chat(self):
        self.set_unpaid_feature_access(False)
        requests = [
            (self.thread, {"text": "Hi"}),
            (reverse("chat-read", args=[self.trainer.pk]), {"through_id": self.message.pk}),
        ]
        for url, data in requests:
            with self.subTest(url=url):
                response = self.client.post(url, data, format="json")
                self.assertEqual(response.status_code, 402)
                self.assertEqual(response.data["code"], "membership_payment_required")
        self.assertEqual(ChatMessage.objects.count(), 1)
        self.assertFalse(ChatReadState.objects.exists())

    def test_staff_roles_and_file_scopes_hold_when_feature_access_is_off(self):
        self.set_unpaid_feature_access(False)
        self.client.credentials()
        self.assert_access_status(self.body_urls, 401)
        self.assertEqual(self.client.get(self.attachment_file).status_code, 401)

        stranger = User.objects.create(username="stranger", national_id="0000000006")
        self.client.force_authenticate(stranger)
        self.assert_access_status([self.body_file, self.measurement_detail, self.condition_detail], 404)

        for viewer, expected in ((self.trainer, 200), (self.other_trainer, 404), (self.accounting, 404)):
            with self.subTest(viewer=viewer.username):
                self.client.force_authenticate(viewer)
                response = self.client.get(self.body_file)
                self.assertEqual(response.status_code, expected)
                response.close()
        self.client.force_authenticate(self.trainer)
        response = self.client.get(self.attachment_file)
        self.assertEqual(response.status_code, 200)
        response.close()
        self.client.force_authenticate(self.other_trainer)
        self.assertEqual(self.client.get(self.attachment_file).status_code, 404)
        self.client.force_authenticate(self.accounting)
        self.assertEqual(self.client.get(self.attachment_file).status_code, 403)
        self.assertEqual(self.client.get(reverse("food-list")).status_code, 200)
        self.assertEqual(self.client.post(reverse("food-list"), {"name": "Apple"}).status_code, 403)
