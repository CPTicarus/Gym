from pathlib import Path
from tempfile import TemporaryDirectory

from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.branding.models import GymBranding

from .models import Post


GIF = b"GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff\x00\x00\x00!\xf9\x04\x00\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;"


class BlogCoverAccessTests(APITestCase):
    def setUp(self):
        media_root = TemporaryDirectory()
        self.addCleanup(media_root.cleanup)
        self.enterContext(self.settings(MEDIA_ROOT=media_root.name))
        blog_uploads = Path(media_root.name) / "blog"
        blog_uploads.mkdir()
        (blog_uploads / "existing.gif").write_bytes(GIF)

        self.author = User.objects.create_user(username="author", national_id="1", role=User.Role.TRAINER)
        self.member = User.objects.create_user(username="member", national_id="2", role=User.Role.MEMBER)
        self.post = Post.objects.create(
            title="Blog post", content="Article", author=self.author, cover_image="blog/existing.gif",
        )
        self.post_url = f"/api/blog-posts/{self.post.pk}/"
        self.cover_url = f"{self.post_url}cover/"

    def test_draft_cover_visibility_matches_the_post(self):
        self.assertEqual(self.client.get(self.cover_url).status_code, status.HTTP_401_UNAUTHORIZED)
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.get(self.post_url).status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client.get(self.cover_url).status_code, status.HTTP_404_NOT_FOUND)
        other_trainer = User.objects.create_user(username="other", national_id="3", role=User.Role.TRAINER)
        self.client.force_authenticate(other_trainer)
        self.assertEqual(self.client.get(self.cover_url).status_code, status.HTTP_404_NOT_FOUND)

        self.client.force_authenticate(self.author)
        data = self.client.get(self.post_url).data
        self.assertEqual(data["cover_image"], f"http://testserver{self.cover_url}")
        response = self.client.get(self.cover_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(b"".join(response.streaming_content), GIF)

        admin = User.objects.create_user(username="boss", national_id="4", role=User.Role.ADMIN)
        self.client.force_authenticate(admin)
        response = self.client.get(self.cover_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response.close()

    def test_policy_restricts_published_cover_and_api_in_open_session(self):
        self.post.status = Post.Status.PUBLISHED
        self.post.save()
        self.client.force_authenticate(self.member)
        response = self.client.get(self.cover_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response.close()
        self.assertEqual(self.client.get("/media/blog/existing.gif").status_code, status.HTTP_404_NOT_FOUND)

        GymBranding.objects.create(pk=1, allow_unpaid_feature_access=False)
        for url in ("/api/blog-posts/", self.post_url, self.cover_url):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertEqual(response.status_code, status.HTTP_402_PAYMENT_REQUIRED)
                self.assertEqual(response.data["code"], "membership_payment_required")
