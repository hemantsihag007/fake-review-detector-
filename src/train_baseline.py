"""Train the baseline model (TF-IDF + stylometric features + Logistic Regression).

Usage:  python src/train_baseline.py [path/to/data.csv]
The CSV needs the columns: text, label (1 = fake/spam, 0 = genuine).
"""
import sys
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from scipy.sparse import hstack, csr_matrix
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, precision_recall_fscore_support
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from src.features import stylometric_vector, FEATURE_NAMES  # noqa: E402

MODEL_PATH = ROOT / "models" / "baseline.joblib"
METRICS_PATH = ROOT / "models" / "metrics.json"


def train(csv_path=None, source=None, quiet=False):
    csv_path = Path(csv_path or ROOT / "data" / "sample_reviews.csv")
    df = pd.read_csv(csv_path).dropna(subset=["text", "label"]).drop_duplicates(subset="text")
    df["label"] = df["label"].astype(int)
    if source is None:
        source = df["source"].iloc[0] if "source" in df.columns else csv_path.name
    tr, te = train_test_split(df, test_size=0.2, random_state=42, stratify=df["label"])

    tfidf = TfidfVectorizer(lowercase=True, ngram_range=(1, 2), min_df=2, max_features=30000, sublinear_tf=True)
    scaler = StandardScaler()
    Xt = tfidf.fit_transform(tr["text"])
    Xs = scaler.fit_transform(np.vstack([stylometric_vector(t) for t in tr["text"]]))
    clf = LogisticRegression(max_iter=2000, C=1.0, class_weight="balanced")
    clf.fit(hstack([Xt, csr_matrix(Xs)]).tocsr(), tr["label"])

    Xt2 = tfidf.transform(te["text"])
    Xs2 = scaler.transform(np.vstack([stylometric_vector(t) for t in te["text"]]))
    pred = clf.predict(hstack([Xt2, csr_matrix(Xs2)]).tocsr())
    p, r, f1, _ = precision_recall_fscore_support(te["label"], pred, average="binary")
    metrics = {
        "source": source, "model": "TF-IDF (1-2 grams) + stylometric features + Logistic Regression",
        "n_train": int(len(tr)), "n_test": int(len(te)),
        "accuracy": round(float(accuracy_score(te["label"], pred)), 4),
        "precision": round(float(p), 4), "recall": round(float(r), 4), "f1": round(float(f1), 4),
    }
    MODEL_PATH.parent.mkdir(exist_ok=True)
    joblib.dump({"tfidf": tfidf, "scaler": scaler, "clf": clf, "feature_names": FEATURE_NAMES}, MODEL_PATH)
    METRICS_PATH.write_text(json.dumps(metrics, indent=2))
    if not quiet:
        print(json.dumps(metrics, indent=2))
        print(f"Saved model to {MODEL_PATH}")
    return metrics


if __name__ == "__main__":
    train(sys.argv[1] if len(sys.argv) > 1 else None)
