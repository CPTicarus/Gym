from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models


MAX_CHAT_MEDIA_SIZE_MB = 100
MAX_CHAT_MEDIA_RETENTION_DAYS = 36500


class GymBranding(models.Model):
    """Gym-wide settings and administrator overrides for the bundled branding."""

    overrides = models.JSONField(default=dict)
    chat_media_max_size_mb = models.PositiveIntegerField(
        default=25, validators=[MinValueValidator(1), MaxValueValidator(MAX_CHAT_MEDIA_SIZE_MB)],
    )
    chat_media_retention_days = models.PositiveIntegerField(
        default=30, null=True, blank=True,
        validators=[MinValueValidator(1), MaxValueValidator(MAX_CHAT_MEDIA_RETENTION_DAYS)],
    )

    self_signup_enabled = models.BooleanField(default=True)
    allow_unpaid_feature_access = models.BooleanField(default=True)
    plans_included_in_membership = models.BooleanField(default=True)
    member_chooses_trainer = models.BooleanField(default=True)

    @classmethod
    def current(cls):
        return cls.objects.filter(pk=1).first() or cls()

    @property
    def chat_media(self):
        return {
            "chat_media_max_size_mb": self.chat_media_max_size_mb,
            "chat_media_retention_days": self.chat_media_retention_days,
        }

    @classmethod
    def chat_media_settings(cls):
        return cls.current().chat_media


class BackupDownloadTicket(models.Model):
    digest = models.CharField(primary_key=True, max_length=64, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    kind = models.CharField(max_length=8)
    file_name = models.CharField(max_length=64)
    expires_at = models.DateTimeField(db_index=True)


class PlanSuggestionSettings(models.Model):
    """The encrypted provider credential for this gym's deployment."""

    class Provider(models.TextChoices):
        OPENAI = "openai", "OpenAI"
        ANTHROPIC = "anthropic", "Anthropic Claude"
        GEMINI = "gemini", "Google Gemini"

    provider = models.CharField(max_length=16, choices=Provider.choices, default=Provider.OPENAI)
    encrypted_api_key = models.TextField(editable=False)
