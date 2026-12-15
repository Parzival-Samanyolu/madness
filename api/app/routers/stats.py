"""Stats tab: a user's own numbers, streaks, habits and per-model use (the fun page, not the bill)."""
from collections import Counter, defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db, utcnow
from ..models import Conversation, Message, Usage, User
from ..security import current_user

router = APIRouter(prefix="/api", tags=["stats"])

HEATMAP_DAYS = 371  # 53 weeks, like a GitHub contribution calendar


def model_label(model: str, admin: bool) -> str:
    """Admins see real model names; everyone else sees the public name (the real ones stay private)."""
    s = get_settings()
    if not model:
        return "Earlier (not tracked)"
    if admin:
        return model
    return s.public_model if model == s.model_name else f"{s.public_model} (backup)"


def streaks(days: set[date], today: date) -> tuple[int, int]:
    """(current streak, longest streak) in days. A streak still counts if you haven't been on yet today."""
    longest = run = 0
    prev = None
    for d in sorted(days):
        run = run + 1 if prev and d - prev == timedelta(days=1) else 1
        longest = max(longest, run)
        prev = d
    current = 0
    d = today if today in days else today - timedelta(days=1)
    while d in days:
        current += 1
        d -= timedelta(days=1)
    return current, longest


@router.get("/stats")
def stats(tz: int = 0, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """`tz` is the browser's offset from UTC in minutes (e.g. +180 for Istanbul), so hours and days are local."""
    tz = max(-840, min(tz, 840))
    shift = timedelta(minutes=tz)
    local = lambda t: t + shift  # noqa: E731
    today = local(utcnow()).date()

    usage = db.execute(
        select(Usage.created_at, Usage.source, Usage.prompt_tokens, Usage.completion_tokens,
               Usage.cached_tokens, Usage.cost_usd, Usage.model)
        .where(Usage.user_id == user.id)).all()

    per_day: dict[date, int] = defaultdict(int)
    hours, weekdays = Counter(), Counter()
    models: dict[str, dict] = {}
    totals = {"prompt_tokens": 0, "completion_tokens": 0, "cached_tokens": 0, "cost_usd": 0.0,
              "requests": 0, "web_tokens": 0, "api_tokens": 0}
    first = None
    for created, source, pt, ct, cached, cost, model in usage:
        t = local(created)
        tokens = (pt or 0) + (ct or 0)
        per_day[t.date()] += tokens
        hours[t.hour] += 1
        weekdays[t.weekday()] += 1
        totals["prompt_tokens"] += pt or 0
        totals["completion_tokens"] += ct or 0
        totals["cached_tokens"] += cached or 0
        totals["cost_usd"] += cost or 0
        totals["requests"] += 1
        totals[f"{source}_tokens" if source in ("web", "api") else "web_tokens"] += tokens
        label = model_label(model or "", user.is_admin)
        m = models.setdefault(label, {"model": label, "tokens": 0, "requests": 0, "output_tokens": 0})
        m["tokens"] += tokens
        m["requests"] += 1
        m["output_tokens"] += ct or 0
        first = t if first is None or t < first else first
    totals["cost_usd"] = round(totals["cost_usd"], 4)

    # chats and messages (the website only; API calls aren't saved as chats)
    msgs = db.execute(
        select(Message.conversation_id, Message.role, Message.created_at, func.length(Message.content))
        .join(Conversation, Conversation.id == Message.conversation_id)
        .where(Conversation.user_id == user.id)).all()
    per_conv = Counter()
    yours = answers = your_chars = answer_chars = 0
    for cid, role, created, length in msgs:
        per_conv[cid] += 1
        if role == "user":
            yours += 1
            your_chars += length or 0
        else:
            answers += 1
            answer_chars += length or 0
        t = local(created)
        first = t if first is None or t < first else first
    chats = db.scalar(select(func.count()).select_from(Conversation).where(Conversation.user_id == user.id)) or 0
    longest_chat = None
    if per_conv:
        cid, n = per_conv.most_common(1)[0]
        longest_chat = {"id": cid, "title": db.get(Conversation, cid).title, "messages": n}

    active = {d for d, v in per_day.items() if v > 0}
    current, longest = streaks(active, today)
    best_day = max(per_day.items(), key=lambda kv: kv[1], default=None)
    start = today - timedelta(days=HEATMAP_DAYS - 1)

    return {
        "today": today.isoformat(),
        "first_seen": first.date().isoformat() if first else None,
        "totals": {**totals, "chats": chats, "messages_sent": yours, "answers": answers,
                   "your_chars": your_chars, "answer_chars": answer_chars},
        "days_active": len(active),
        "current_streak": current,
        "longest_streak": longest,
        "best_day": {"date": best_day[0].isoformat(), "tokens": best_day[1]} if best_day and best_day[1] else None,
        "longest_chat": longest_chat,
        "hours": [hours.get(h, 0) for h in range(24)],
        "weekdays": [weekdays.get(d, 0) for d in range(7)],  # Monday first
        "heatmap": [{"date": (start + timedelta(days=i)).isoformat(), "tokens": per_day.get(start + timedelta(days=i), 0)}
                    for i in range(HEATMAP_DAYS)],
        "models": sorted(models.values(), key=lambda m: -m["tokens"]),
    }
