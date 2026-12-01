"""Review Inspector: Flask app for the Fake & Spam Product Review Detector."""
import json
import re
import sys
from pathlib import Path

import joblib
import numpy as np
from flask import Flask, jsonify, render_template, request
from scipy.sparse import hstack, csr_matrix

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from src.features import FEATURE_LABELS, FEATURE_NAMES, rule_flags, stylometric_features, stylometric_vector  # noqa: E402
from src.train_baseline import MODEL_PATH, METRICS_PATH, train  # noqa: E402

MAX_CHARS = 5000
MAX_BATCH = 500
SEGMENT_RE = re.compile(r"[A-Za-z0-9]+(?:'[A-Za-z]+)?|\s+|[^\sA-Za-z0-9]")

app = Flask(__name__)


def load_model():
    """Load the saved model; retrain on the bundled sample data if it is missing or incompatible."""
    try:
        return joblib.load(MODEL_PATH)
    except Exception as exc:  # missing file or scikit-learn version mismatch
        print(f"[info] Could not load {MODEL_PATH.name} ({exc.__class__.__name__}). Training a fresh demo model...")
        train(quiet=True)
        return joblib.load(MODEL_PATH)


BUNDLE = load_model()
TFIDF, SCALER, CLF = BUNDLE["tfidf"], BUNDLE["scaler"], BUNDLE["clf"]
N_TFIDF = len(TFIDF.vocabulary_)
VOCAB = TFIDF.vocabulary_
UNIGRAMS = {i: t for t, i in VOCAB.items() if " " not in t}  # feature index -> word
COEF = CLF.coef_[0]  # positive coefficient pushes toward "fake" (label 1)


def model_meta():
    try:
        return json.loads(METRICS_PATH.read_text())
    except Exception:
        return {"source": "unknown"}


def clamp(p):
    """Keep displayed scores within 1-99% so the UI never claims certainty."""
    return min(max(p, 0.01), 0.99)


def confidence_label(p):
    certainty = abs(p - 0.5) * 2
    return "high" if certainty >= 0.7 else "medium" if certainty >= 0.4 else "low"


def verdict_for(p):
    return "fake" if p >= 0.6 else "genuine" if p <= 0.4 else "uncertain"


def features_matrix(texts):
    Xt = TFIDF.transform([t.lower() for t in texts])
    Xs = SCALER.transform(np.vstack([stylometric_vector(t) for t in texts]))
    return Xt, Xs, hstack([Xt, csr_matrix(Xs)]).tocsr()


def analyse(text):
    Xt, Xs, X = features_matrix([text])
    p = clamp(float(CLF.predict_proba(X)[0, 1]))

    # Word contributions: coefficient x TF-IDF weight (unigrams), positive = pushes toward fake
    row = Xt[0]
    contrib = {}
    for idx, val in zip(row.indices, row.data):
        term = UNIGRAMS.get(int(idx))
        if term:
            contrib[term] = float(COEF[idx] * val)
    max_abs = max((abs(v) for v in contrib.values()), default=0.0) or 1.0

    tokens = []
    for seg in SEGMENT_RE.findall(text):
        key = seg.lower()
        w = contrib.get(key, 0.0) / max_abs if re.match(r"[A-Za-z0-9]", seg) else 0.0
        tokens.append({"t": seg, "w": round(w, 3)})

    words = sorted(contrib.items(), key=lambda kv: kv[1])
    top_fake = [{"word": w, "score": round(s, 4)} for w, s in reversed(words) if s > 0][:6]
    top_genuine = [{"word": w, "score": round(s, 4)} for w, s in words if s < 0][:6]

    style_raw = stylometric_features(text)
    style = []
    for i, name in enumerate(FEATURE_NAMES):
        effect = float(COEF[N_TFIDF + i] * Xs[0, i])
        style.append({"name": name, "label": FEATURE_LABELS[name], "value": round(style_raw[name], 3),
                      "effect": round(effect, 4)})
    style.sort(key=lambda s: abs(s["effect"]), reverse=True)

    return {
        "label": verdict_for(p),
        "probability_fake": round(p, 4),
        "confidence": confidence_label(p),
        "tokens": tokens,
        "top_fake_words": top_fake,
        "top_genuine_words": top_genuine,
        "style_signals": style[:6],
        "flags": rule_flags(text),
        "stats": {"words": int(style_raw["n_words"]), "chars": len(text),
                  "reading_ease": round(style_raw["flesch"], 1)},
    }


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/model-info")
def model_info():
    return jsonify(model_meta())


@app.route("/api/predict", methods=["POST"])
def predict():
    data = request.get_json(silent=True) or {}
    text = str(data.get("text", "")).strip()
    if not text:
        return jsonify({"error": "Enter some review text first."}), 400
    if not re.search(r"[A-Za-z]", text):
        return jsonify({"error": "The review needs some words, not just numbers or symbols."}), 400
    return jsonify(analyse(text[:MAX_CHARS]))


@app.route("/api/batch", methods=["POST"])
def batch():
    data = request.get_json(silent=True) or {}
    texts = [str(t).strip()[:MAX_CHARS] for t in (data.get("texts") or []) if str(t).strip()]
    if not texts:
        return jsonify({"error": "No reviews found. Add one review per line."}), 400
    texts = texts[:MAX_BATCH]
    _, _, X = features_matrix(texts)
    probs = [clamp(float(p)) for p in CLF.predict_proba(X)[:, 1]]
    results = [{"text": t, "probability_fake": round(float(p), 4), "label": verdict_for(float(p)),
                "flag_count": sum(1 for f in rule_flags(t) if f["severity"] != "good")}
               for t, p in zip(texts, probs)]
    return jsonify({"results": results, "truncated": len(data.get("texts") or []) > MAX_BATCH})


if __name__ == "__main__":
    print("Review Inspector running at http://127.0.0.1:5000")
    app.run(host="127.0.0.1", port=5000, debug=False)
