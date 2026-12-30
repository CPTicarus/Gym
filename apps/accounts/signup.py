"""Public signup policy."""

from apps.branding.models import GymBranding


def signup_policy():
    return GymBranding.current()
