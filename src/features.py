"""Shared feature code.

The notebook, the training script and the Flask app all use these functions,
so a review gets exactly the same features at training time and at prediction time.
"""
import re
import math
import numpy as np

SUPERLATIVES = {
    "best", "perfect", "amazing", "awesome", "excellent", "incredible", "outstanding",
    "fantastic", "wonderful", "flawless", "flawlessly", "unbelievable", "greatest",
    "superb", "phenomenal", "brilliant", "stunning", "exceptional", "unmatched", "ultimate",
}

GENERIC_PHRASES = [
    "highly recommend", "must buy", "must have", "must-have", "best ever", "five stars",
    "5 stars", "love it", "exceeds all", "exceeded my expectations", "exceeds my expectations",
    "buy it now", "do not hesitate", "don't hesitate", "you will not be disappointed",
    "you won't be disappointed", "hands down", "worth every penny", "will buy again",
    "will definitely buy", "great product", "great quality", "value for money",
]

PROMO_RE = re.compile(
    r"(https?://|www\.|\b[\w-]+\.(com|net|org|in|co|shop|store)\b|@[\w-]+\.\w+|"
    r"promo code|discount code|coupon|use code|whatsapp|dm me|contact us|click here)",
    re.IGNORECASE,
)
FIRST_PERSON = {"i", "me", "my", "mine", "we", "our", "us", "myself", "i've", "i'm", "i'd", "we've"}
CONTRAST_RE = re.compile(
    r"\b(but|however|although|though|only complaint|downside|drawback|wish|unfortunately|"
    r"could be better|not perfect|a bit|slightly)\b", re.IGNORECASE)
DETAIL_RE = re.compile(
    r"(\d|\b(days?|weeks?|months?|hours?|years?|battery|screen|size|fit|color|colour|price|"
    r"charger|box|packaging|delivery|arrived|warranty|returned|stopped working)\b)", re.IGNORECASE)

FEATURE_NAMES = [
    "n_words", "avg_word_len", "avg_sentence_len", "caps_ratio", "allcaps_words",
    "exclam_count", "question_count", "punct_ratio", "lexical_diversity", "flesch",
    "digit_ratio", "superlative_count", "first_person_ratio", "generic_phrase_count", "has_promo",
]

FEATURE_LABELS = {
    "n_words": "Review length",
    "avg_word_len": "Average word length",
    "avg_sentence_len": "Sentence length",
    "caps_ratio": "Capital letters",
    "allcaps_words": "ALL-CAPS words",
    "exclam_count": "Exclamation marks",
    "question_count": "Question marks",
    "punct_ratio": "Punctuation density",
    "lexical_diversity": "Word variety",
    "flesch": "Reading ease",
    "digit_ratio": "Numbers and digits",
    "superlative_count": "Superlatives",
    "first_person_ratio": "First-person words",
    "generic_phrase_count": "Stock phrases",
    "has_promo": "Link, email or promo code",
}

_LOG_FEATURES = {"n_words", "allcaps_words", "exclam_count", "question_count",
                 "superlative_count", "generic_phrase_count"}


def tokenize(text):
    return re.findall(r"[A-Za-z0-9']+", text)


def count_syllables(word):
    word = re.sub(r"[^a-z]", "", word.lower())
    if not word:
        return 0
    n = len(re.findall(r"[aeiouy]+", word))
    if word.endswith("e") and not word.endswith("le") and n > 1:
        n -= 1
    return max(n, 1)


def stylometric_features(text):
    """Return a dict of writing-style features for one review."""
    text = text or ""
    words = tokenize(text)
    n_words = len(words)
    if n_words == 0:
        return {name: 0.0 for name in FEATURE_NAMES}
    lower = [w.lower() for w in words]
    letters = re.findall(r"[A-Za-z]", text)
    upper = re.findall(r"[A-Z]", text)
    sentences = [s for s in re.split(r"[.!?]+", text) if s.strip()] or [text]
    syllables = sum(count_syllables(w) for w in words)
    flesch = 206.835 - 1.015 * (n_words / len(sentences)) - 84.6 * (syllables / n_words)
    low = text.lower()
    n_chars = max(len(text), 1)
    punct = len(re.findall(r"[^\w\s]", text))
    return {
        "n_words": float(n_words),
        "avg_word_len": sum(len(w) for w in words) / n_words,
        "avg_sentence_len": n_words / len(sentences),
        "caps_ratio": len(upper) / max(len(letters), 1),
        "allcaps_words": float(sum(1 for w in words if len(w) >= 3 and w.isalpha() and w.isupper())),
        "exclam_count": float(text.count("!")),
        "question_count": float(text.count("?")),
        "punct_ratio": punct / n_chars,
        "lexical_diversity": len(set(lower)) / n_words,
        "flesch": float(max(-20.0, min(120.0, flesch))),
        "digit_ratio": len(re.findall(r"\d", text)) / n_chars,
        "superlative_count": float(sum(1 for w in lower if w in SUPERLATIVES)),
        "first_person_ratio": sum(1 for w in lower if w in FIRST_PERSON) / n_words,
        "generic_phrase_count": float(sum(1 for p in GENERIC_PHRASES if p in low)),
        "has_promo": 1.0 if PROMO_RE.search(text) else 0.0,
    }


def stylometric_vector(text):
    """Feature vector in FEATURE_NAMES order (count features are log-scaled)."""
    f = stylometric_features(text)
    return np.array(
        [math.log1p(f[n]) if n in _LOG_FEATURES else f[n] for n in FEATURE_NAMES],
        dtype=float,
    )


def rule_flags(text):
    """Readable red flags and good signs for one review."""
    f = stylometric_features(text)
    n = int(f["n_words"])
    low = (text or "").lower()
    flags = []

    def add(fid, severity, title, detail):
        flags.append({"id": fid, "severity": severity, "title": title, "detail": detail})

    if n == 0:
        return flags
    if n < 12:
        add("short", "medium", "Very short review",
            f"Only {n} words. Fake reviews are often one-liners with no detail.")
    if f["exclam_count"] >= 3:
        add("exclaim", "high" if f["exclam_count"] >= 5 else "medium", "Lots of exclamation marks",
            f"{int(f['exclam_count'])} exclamation marks. Real reviewers usually sound calmer.")
    if f["allcaps_words"] >= 2:
        add("caps", "high" if f["allcaps_words"] >= 4 else "medium", "Words in ALL CAPS",
            f"{int(f['allcaps_words'])} words are written in capitals to grab attention.")
    if f["superlative_count"] >= 3 or (n >= 5 and f["superlative_count"] / n > 0.12):
        add("superlatives", "high" if f["superlative_count"] >= 5 else "medium",
            "Too many superlatives",
            f"{int(f['superlative_count'])} words like \"best\", \"perfect\" or \"amazing\".")
    found = [p for p in GENERIC_PHRASES if p in low]
    if len(found) >= 2:
        add("stock", "medium", "Stock phrases",
            "Uses generic wording such as " + ", ".join(f"\"{p}\"" for p in found[:3]) + ".")
    if f["has_promo"]:
        add("promo", "high", "Link, email or promo code",
            "Reviews that point readers somewhere else are usually spam.")
    if n >= 25 and f["lexical_diversity"] < 0.55:
        add("repeat", "medium", "Repeats the same words",
            f"Only {round(f['lexical_diversity'] * 100)}% of the words are different.")
    if n >= 8 and f["first_person_ratio"] > 0.15 and not DETAIL_RE.search(text):
        add("selftalk", "low", "Talks about the writer, not the product",
            "Many first-person words and no concrete details about the item.")
    if DETAIL_RE.search(text) and n >= 10:
        add("details", "good", "Specific details",
            "Mentions numbers, time frames or product parts, typical of real use.")
    if CONTRAST_RE.search(text) and n >= 12:
        add("downside", "good", "Mentions a downside",
            "Real experiences usually include something that was not perfect.")
    if n >= 30 and f["lexical_diversity"] > 0.75 and not found:
        add("varied", "good", "Natural, varied wording",
            "Different words throughout and no stock phrases.")
    order = {"high": 0, "medium": 1, "low": 2, "good": 3}
    flags.sort(key=lambda x: order[x["severity"]])
    return flags
