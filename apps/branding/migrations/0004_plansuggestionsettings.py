from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("branding", "0003_backupdownloadticket"),
    ]

    operations = [
        migrations.CreateModel(
            name="PlanSuggestionSettings",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("encrypted_api_key", models.TextField(editable=False)),
            ],
        ),
    ]
