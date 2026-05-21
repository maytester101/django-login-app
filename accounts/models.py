from django.conf import settings
from django.db import models


class LoginAttempt(models.Model):
    username = models.CharField(max_length=150)
    success = models.BooleanField()
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-timestamp"]

    def __str__(self) -> str:
        status = "ok" if self.success else "fail"
        return f"{self.username} @ {self.timestamp} ({status})"


class AgentBugReport(models.Model):
    slug = models.SlugField(max_length=80, unique=True, default="agent-bug-report")
    title = models.CharField(max_length=160, default="Agent Bug Report")
    markdown = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["slug"]

    def __str__(self) -> str:
        return self.title


class TestRunReport(models.Model):
    ENVIRONMENT_CHOICES = [
        ("local", "Local"),
        ("production", "Production"),
    ]
    STATUS_CHOICES = [
        ("PASS", "Pass"),
        ("FAIL", "Fail"),
        ("ERROR", "Error"),
    ]

    agent = models.CharField(max_length=20)
    environment = models.CharField(max_length=20, choices=ENVIRONMENT_CHOICES)
    model = models.CharField(max_length=80, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES)
    output = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.agent} {self.environment} {self.status} @ {self.created_at}"


class UserChart(models.Model):
    KIND_CHOICES = [
        ("bar", "Bar"),
        ("line", "Line"),
        ("pie", "Pie"),
    ]
    GROUPING_CHOICES = [
        ("by-day", "By day"),
        ("by-hour", "By hour"),
        ("by-outcome", "By outcome"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="charts",
    )
    title = models.CharField(max_length=200)
    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    grouping = models.CharField(max_length=20, choices=GROUPING_CHOICES)
    is_public = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        visibility = "public" if self.is_public else "private"
        return f"{self.title} ({self.user.username}, {visibility})"
