from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("branding", "0004_plansuggestionsettings"),
    ]

    operations = [
        migrations.AddField(
            model_name="plansuggestionsettings",
            name="provider",
            field=models.CharField(
                choices=[("openai", "OpenAI"), ("anthropic", "Anthropic Claude"), ("gemini", "Google Gemini")],
                default="openai",
                max_length=16,
            ),
        ),
    ]
