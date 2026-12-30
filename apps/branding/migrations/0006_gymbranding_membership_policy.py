from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("branding", "0005_plansuggestionsettings_provider"),
    ]

    operations = [
        migrations.AddField(
            model_name="gymbranding",
            name="self_signup_enabled",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="gymbranding",
            name="allow_unpaid_feature_access",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="gymbranding",
            name="plans_included_in_membership",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="gymbranding",
            name="member_chooses_trainer",
            field=models.BooleanField(default=True),
        ),
    ]
