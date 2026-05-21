import json
import logging

from django.contrib.auth import logout
from django.core.exceptions import ValidationError
from django.http import Http404, HttpResponse
from django.middleware.csrf import get_token
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from . import services
from .models import TestRunReport, UserChart

logger = logging.getLogger("signin_app")


def _log_event(event: str, request, **fields) -> None:
    payload = {
        "event": event,
        "method": request.method,
        "path": request.path,
        "ip": request.META.get("REMOTE_ADDR", ""),
        "ua": request.META.get("HTTP_USER_AGENT", "")[:200],
    }
    payload.update({k: v for k, v in fields.items() if v is not None})
    logger.info(json.dumps(payload, default=str))


@api_view(["GET"])
@permission_classes([AllowAny])
@ensure_csrf_cookie
def csrf(request):
    return Response({"csrfToken": get_token(request)})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def me(request):
    return Response({"username": request.user.username})


@api_view(["POST"])
@permission_classes([AllowAny])
def login_api(request):
    username = request.data.get("username") or ""
    password = request.data.get("password") or ""
    user = services.authenticate_user(request, username, password)
    if user is None:
        _log_event(
            "login_failure",
            request,
            username=username,
            reason="invalid_credentials",
        )
        return Response(
            {"detail": "Invalid username or password."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    _log_event("login_success", request, username=user.username)
    return Response({"username": user.username})


@api_view(["POST"])
@permission_classes([AllowAny])
def register_api(request):
    username = request.data.get("username") or ""
    password = request.data.get("password") or ""
    try:
        user = services.register_user(request, username, password)
    except ValidationError as exc:
        _log_event(
            "register_failure",
            request,
            username=username,
            reason=" ".join(exc.messages),
        )
        return Response(
            {"detail": " ".join(exc.messages)},
            status=status.HTTP_400_BAD_REQUEST,
        )
    _log_event("register_success", request, username=user.username)
    return Response({"username": user.username}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout_api(request):
    username = getattr(request.user, "username", "")
    logout(request)
    _log_event("logout", request, username=username)
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def attempts_api(request):
    return Response(services.serialize_attempts(request.user))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def charts_api(request):
    if request.method == "GET":
        charts = UserChart.objects.filter(user=request.user)
        return Response([services.serialize_user_chart(chart) for chart in charts])

    title = str(request.data.get("title") or "").strip()
    kind = str(request.data.get("kind") or "").strip()
    grouping = str(request.data.get("grouping") or "").strip()
    is_public = bool(request.data.get("isPublic", True))

    valid_kinds = {choice[0] for choice in UserChart.KIND_CHOICES}
    valid_groupings = {choice[0] for choice in UserChart.GROUPING_CHOICES}
    if kind not in valid_kinds:
        return Response({"detail": "Unknown chart type."}, status=status.HTTP_400_BAD_REQUEST)
    if grouping not in valid_groupings:
        return Response({"detail": "Unknown chart grouping."}, status=status.HTTP_400_BAD_REQUEST)

    chart = services.create_user_chart(
        user=request.user,
        title=title,
        kind=kind,
        grouping=grouping,
        is_public=is_public,
    )
    return Response(services.serialize_user_chart(chart), status=status.HTTP_201_CREATED)


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def public_charts_api(request):
    charts = services.list_public_charts()
    return Response(
        [services.serialize_user_chart(chart, include_points=True) for chart in charts]
    )


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def community_charts_api(request):
    return Response(services.list_community_charts())


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def chart_detail_api(request, chart_id: int):
    try:
        chart = UserChart.objects.get(pk=chart_id, user=request.user)
    except UserChart.DoesNotExist:
        return Response({"detail": "Chart not found."}, status=status.HTTP_404_NOT_FOUND)

    if request.method == "DELETE":
        chart.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    if "isPublic" in request.data:
        chart.is_public = bool(request.data.get("isPublic"))
    if "title" in request.data:
        title = str(request.data.get("title") or "").strip()
        if title:
            chart.title = title
    chart.save()
    return Response(services.serialize_user_chart(chart))


@api_view(["GET"])
@permission_classes([AllowAny])
def agent_bug_report_api(request):
    report = services.get_agent_bug_report()
    if report is None:
        return Response(
            {"detail": "Agent bug report has been removed."},
            status=status.HTTP_404_NOT_FOUND,
        )
    return Response(services.serialize_agent_bug_report(report))


@api_view(["GET", "POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def test_run_reports_api(request):
    if request.method == "GET":
        environment = request.query_params.get("environment") or None
        reports = services.list_test_run_reports(environment=environment)[:100]
        return Response(
            [
                services.serialize_test_run_report(report)
                for report in reports
            ]
        )

    agent = str(request.data.get("agent") or "").strip()
    environment = str(request.data.get("environment") or "").strip()
    model = str(request.data.get("model") or "").strip()
    report_status = str(request.data.get("status") or "").strip().upper()
    output = str(request.data.get("output") or "")

    if agent not in {"C-API", "C-UI"}:
        return Response({"detail": "Unknown testing agent."}, status=status.HTTP_400_BAD_REQUEST)
    if environment not in {"local", "production"}:
        return Response({"detail": "Unknown testing environment."}, status=status.HTTP_400_BAD_REQUEST)
    if report_status not in {"PASS", "FAIL", "ERROR"}:
        return Response({"detail": "Unknown testing status."}, status=status.HTTP_400_BAD_REQUEST)
    if not output:
        return Response({"detail": "Report output is required."}, status=status.HTTP_400_BAD_REQUEST)

    report = services.create_test_run_report(
        agent=agent,
        environment=environment,
        model=model,
        status=report_status,
        output=output,
    )
    return Response(
        services.serialize_test_run_report(report),
        status=status.HTTP_201_CREATED,
    )


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def test_run_report_download_api(request, report_id: int):
    try:
        report = TestRunReport.objects.get(pk=report_id)
    except TestRunReport.DoesNotExist as exc:
        raise Http404 from exc

    created = report.created_at.strftime("%Y-%m-%d-%H-%M-%S")
    filename = f"{report.agent}-{report.environment}-{created}.txt"
    content = "\n".join(
        [
            f"Agent: {report.agent}",
            f"Environment: {report.environment}",
            f"Model: {report.model}",
            f"Status: {report.status}",
            f"Created: {report.created_at.isoformat()}",
            "",
            report.output,
            "",
        ]
    )
    response = HttpResponse(content, content_type="text/plain; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response
