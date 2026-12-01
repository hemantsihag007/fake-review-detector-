# Fake & Spam Product Review Detector (NLP-07)

**Review Inspector** is a web app that takes a product review and tells you whether it looks **genuine or fake/spam**,
with a confidence score, highlighted words, and plain-language red flags.

* Student: Hemant Silhag, Roll No. 14
* Course: CSB306 Natural Language Processing
* Domain: E-Commerce, NLP / Machine Learning

> **Important:** the model that ships in `models/` is a **demo model trained on a small synthetic sample** so the app works
> immediately. Its near-perfect scores are not meaningful. Run `notebooks/train_model.ipynb` on the real datasets to get
> honest results (see "Train on real data").

---

## 1. How to run it

You need Python 3.9 or newer.

```bash
# 1. open a terminal inside this folder (fake-review-detector)
python -m venv .venv

# 2. activate it
#    Windows (PowerShell):  .venv\Scripts\Activate.ps1
#    Windows (cmd):         .venv\Scripts\activate.bat
#    macOS / Linux:         source .venv/bin/activate

# 3. install the packages
pip install -r requirements.txt

# 4. start the app
python app.py
```

Open **http://127.0.0.1:5000** in your browser. Stop the server with `Ctrl + C`.

If you see a scikit-learn version warning or the model fails to load, the app retrains a fresh demo model automatically on first start (a few seconds).
You can also do it by hand: `python src/train_baseline.py`.

The page uses Google Fonts when online and falls back to system fonts offline, so it works either way.

## 2. What you can do in the app

| Feature | Where | What it does |
|---|---|---|
| Live writing signals | Inspect | Meters for exclamation marks, capitals, superlatives, stock phrases and word variety update as you type. |
| Example reviews | Inspect | One click loads a detailed, short, hype, bot-like or promo-spam review. Shuffle picks one at random. |
| Score and verdict | Inspect | Likely fake / Likely genuine / Can't tell, a percentage and a confidence level on a scale. |
| Annotated review | Inspect | Words are highlighted pink (push toward fake) or teal (push toward genuine). A slider sets the sensitivity. |
| Red flags and good signs | Inspect | Rule-based explanations such as "9 exclamation marks" or "mentions a downside". |
| What moved the score | Inspect | Bar chart of the top words and writing-style features behind the score. |
| Re-check as I type | Inspect | Turn it on, edit the text, and the score updates (what-if testing). |
| Copy report | Inspect | Copies a text summary of the result. |
| Batch check | Batch | Paste many reviews or drop a CSV/TXT file, then filter, search, sort and export results as CSV. |
| History | History | Past inspections saved in your browser, with open, remove and export. |
| Dark mode | Header | Remembers your choice. Ctrl + Enter also runs an inspection. |

## 3. How it relates to NLP

Fake-review detection is a **text classification** task, one of the core applications of NLP. The program turns raw
text into numbers (features), learns patterns that separate fake from genuine writing, and explains the result.

| Syllabus topic (CSB306) | Where it appears in this project |
|---|---|
| Phases of NLP, pipeline (Unit I) | Raw review > cleaning > tokens > features > model > explanation, all visible in `app.py` and the notebook. |
| Morphology, syntax, semantics (Unit I) | Word forms and sentence length feed the style features. POS tags show how fake reviews use adjectives and adverbs. |
| Text cleaning, tokenisation, stemming, lemmatisation (Unit II) | Notebook section 3 builds the pipeline and measures how each step changes accuracy. |
| Unigram, bigram, N-gram models and Laplace smoothing (Unit II) | Notebook section 4 trains one bigram language model per class and classifies by likelihood. |
| POS tagging (Unit III) | Notebook section 5 compares part-of-speech use in fake and genuine reviews. |
| Bag of Words and TF-IDF (Unit III) | Notebook section 6 compares them. The app uses TF-IDF with 1-2 word n-grams. |
| Feature extraction (CO3) | `src/features.py`: 15 stylometric features such as readability, lexical diversity, ALL-CAPS words, stock phrases. |
| Transformers and BERT, fine-tuning (Unit V, CO5) | Notebook section 8 fine-tunes DistilBERT and compares it with the traditional model. |
| Classification metrics | Accuracy, precision, recall, F1 and the confusion matrix in notebook section 9 compare all the models. |

## 4. What we do, step by step

1. **Collect data.** Deceptive Opinion Spam (Ott et al.) and the Amazon Fake Reviews dataset, labelled genuine or fake.
2. **Clean and preprocess.** Remove duplicates and empty reviews, normalise whitespace, lowercase, tokenise.
3. **Extract features.**
   * *Content:* TF-IDF over 1-2 word n-grams shows which words and phrases each class prefers.
   * *Style:* review length, average word length, capital-letter ratio, ALL-CAPS words, exclamation marks, punctuation density, lexical diversity, Flesch reading ease, superlatives, first-person words, stock phrases, links or promo codes.
4. **Train and compare models.** Bigram language models, Bag of Words, TF-IDF, TF-IDF + style (the baseline used by the app), Linear SVM, and fine-tuned DistilBERT.
5. **Evaluate** with accuracy, precision, recall, F1 and a confusion matrix.
6. **Explain.** In the app, each word's score is its learned weight multiplied by its TF-IDF value, and the style features show their own contribution. LIME gives a second view in the notebook.
7. **Serve** the model through Flask (`/api/predict`, `/api/batch`) with the interactive front end in `templates/` and `static/`.

## 5. Train on real data

1. Upload the project (or just `notebooks/train_model.ipynb`) to **Google Colab** and choose Runtime > Change runtime type > T4 GPU for the BERT part.
2. Run all cells. The notebook downloads both datasets through `kagglehub`. If a download fails, upload the CSV files yourself (instructions are in section 2 of the notebook).
3. At the end, download `baseline.joblib` and `metrics.json` and put them in this project's `models/` folder.
4. Restart `python app.py`. The demo banner disappears and the footer shows your real F1 score.

Running the notebook locally from the `notebooks/` folder saves into `models/` automatically
(`pip install jupyter matplotlib nltk lime kagglehub` first).

## 6. Project structure

```
fake-review-detector/
├── app.py                    Flask server and API
├── requirements.txt
├── src/
│   ├── features.py           style features and rule-based flags (shared by app and notebook)
│   ├── train_baseline.py     trains the baseline model from a CSV
│   └── make_demo_data.py     creates the synthetic demo dataset
├── data/sample_reviews.csv   synthetic demo data (label 1 = fake)
├── models/                   baseline.joblib and metrics.json
├── notebooks/train_model.ipynb
├── templates/index.html
└── static/{css/style.css, js/app.js}
```

## 7. API

```bash
curl -X POST http://127.0.0.1:5000/api/predict -H "Content-Type: application/json" \
     -d '{"text": "BEST PRODUCT EVER!!! Highly recommend!!!"}'

curl -X POST http://127.0.0.1:5000/api/batch -H "Content-Type: application/json" \
     -d '{"texts": ["Works fine, battery lasts two days.", "Perfect! Must buy!!!"]}'
```

## 8. Limitations

* The bundled model is trained on synthetic data, so use it only to demo the interface.
* Style-based detection can wrongly flag short, enthusiastic or non-native-English reviews. Treat the score as a hint for a human, not as proof.
* Reviews written by modern LLMs can be very fluent and hard to catch. Fine-tuned BERT helps but is not perfect.
* Datasets such as Deceptive Opinion Spam cover hotels, so results on other products may be weaker.
