"""Generate a small SYNTHETIC review dataset so the app runs out of the box.

This is only for a first demo. For real results, train on the Deceptive Opinion Spam
and Amazon Fake Reviews datasets using notebooks/train_model.ipynb.
Label: 1 = fake/spam, 0 = genuine.
"""
import random
import csv
from pathlib import Path

PRODUCTS = {
    "wireless earbuds": (["battery", "charging case", "bass", "noise cancelling", "fit", "Bluetooth connection"],
                         ["case feels a bit flimsy", "touch controls are too sensitive", "left bud disconnects sometimes"]),
    "blender": (["motor", "glass jar", "ice crushing", "lid", "cleanup"],
                ["it is quite loud", "the lid is hard to lock", "the cord is short"]),
    "phone case": (["grip", "edges", "buttons", "wireless charging fit", "clear back"],
                   ["it yellowed after a month", "the buttons feel stiff", "it adds some bulk"]),
    "yoga mat": (["grip", "cushioning", "thickness", "carry strap", "surface"],
                 ["it smells like rubber at first", "the edges curl slightly", "it slides a little on carpet"]),
    "laptop stand": (["stability", "height adjustment", "aluminium build", "fold-down design"],
                     ["the rubber pads came loose", "it wobbles on soft desks", "it is heavier than expected"]),
    "water bottle": (["insulation", "lid", "size", "powder coat", "cap seal"],
                     ["the paint chipped after a few drops", "it does not fit my cup holder", "the lid leaks if tilted"]),
    "desk lamp": (["brightness levels", "arm", "base", "warm light mode", "USB port"],
                  ["the arm droops over time", "the switch is fiddly", "the cable is thin"]),
    "backpack": (["zippers", "padding", "laptop sleeve", "water resistance", "pockets"],
                 ["the straps dig in when it is full", "the zipper snagged once", "it is a little small"]),
}
UNITS = ["days", "weeks", "months"]
SITES = ["bestdealz", "cheapbuyonline", "megasavings", "topoffers", "dealhunt"]


def genuine(r):
    p = r.choice(list(PRODUCTS))
    feats, nits = PRODUCTS[p]
    n = r.randint(2, 11)
    unit = r.choice(UNITS)
    openers = [
        f"I've been using this {p} for about {n} {unit} now.",
        f"Bought the {p} for my sister and here is my take after {n} {unit}.",
        f"Picked up this {p} on sale for ${r.randint(12, 90)}.",
        f"Ordered the {p} after reading a few reviews, it arrived in {r.randint(2, 6)} days.",
        f"Used the {p} daily for {n} {unit}.",
    ]
    pros = [
        f"The {r.choice(feats)} is good, especially when I use it at {r.choice(['work', 'home', 'the gym', 'night'])}.",
        f"{r.choice(feats).capitalize()} works well and I haven't had any problems so far.",
        f"I like the {r.choice(feats)} but the {r.choice(feats)} is only average.",
        f"The {r.choice(feats)} does what it says, nothing fancy.",
    ]
    cons = [
        f"My only complaint is that {r.choice(nits)}.",
        f"Unfortunately {r.choice(nits)}, which was a bit annoying.",
        f"It could be better if {r.choice(nits)}.",
        f"The downside: {r.choice(nits)}.",
    ]
    closers = [
        f"Overall it is worth the price, I'd say {r.choice([3, 4, 4])} out of 5.",
        "Would I buy it again? Probably, but I would wait for a sale.",
        "Decent for the money.",
        "Does the job, though not perfect.",
        "Fine for everyday use.",
    ]
    parts = [r.choice(openers)] if r.random() < 0.8 else []
    parts.append(r.choice(pros))
    if r.random() < 0.7:
        parts.append(r.choice(cons))
    if r.random() < 0.6:
        parts.append(r.choice(closers))
    text = " ".join(parts)
    if r.random() < 0.15:
        text = text.lower()
    if r.random() < 0.12:
        text = text.rstrip(".") + "!"
    if r.random() < 0.12:  # short honest reviews
        text = r.choice([f"Works fine. {r.choice(nits).capitalize()}.", f"Decent {p} for the price, nothing special.",
                         f"Good {r.choice(feats)}, but {r.choice(nits)}."])
    return text


def fake(r):
    p = r.choice(list(PRODUCTS))
    kind = r.choices(["hype", "promo", "bot", "story"], [0.35, 0.15, 0.30, 0.20])[0]
    if kind == "hype":
        bits = [f"BEST {p.upper()} EVER!!!", "Amazing quality!!!", "Highly recommend to everyone!!!", "Five stars.",
                "Love it, love it, love it!", "Perfect!", "Must buy!!!", "Great product!", "Will buy again.",
                "Excellent product, exactly as described.", "AWESOME PRODUCT!!!", "Fast shipping, great seller."]
        text = " ".join(r.sample(bits, r.randint(2, 4)))
        if r.random() < 0.3:
            text = text.upper()
        return text
    if kind == "promo":
        site = r.choice(SITES)
        return r.choice([
            f"Great {p}! Visit www.{site}.com for 50% off, use code SAVE{r.randint(10, 70)} today.",
            f"Amazing {p}, five stars. Contact us at deals@{site}.com for wholesale prices!",
            f"Best {p} ever. Click here: https://{site}.shop/offers and thank me later.",
        ])
    if kind == "bot":
        g1 = [f"This {p} exceeds all my expectations.", f"I am absolutely thrilled with this {p}.",
              f"This is hands down the best {p} I have ever purchased."]
        g2 = ["The quality is outstanding and the design is sleek and modern.",
              "Everything about it feels premium, durable and well made.",
              "It performs flawlessly and delivers incredible value for money."]
        g3 = [f"I would highly recommend it to anyone looking for a reliable {p}.",
              "Do not hesitate, buy it now and you will not be disappointed.",
              "A must-have for everyone, five stars without a doubt."]
        return " ".join([r.choice(g1), r.choice(g2), r.choice(g3)])
    return (f"My husband and I recently bought this {p} and we absolutely love it. "
            f"It is the perfect {p} for our family. " + r.choice([
                "We will definitely be buying more!", "I would recommend it to all my friends and family.",
                "It has changed our lives and we could not be happier."]))


def main(n_each=1500, seed=42):
    r = random.Random(seed)
    rows = [(genuine(r), 0) for _ in range(n_each)] + [(fake(r), 1) for _ in range(n_each)]
    r.shuffle(rows)
    out = Path(__file__).resolve().parent.parent / "data" / "sample_reviews.csv"
    out.parent.mkdir(exist_ok=True)
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["text", "label", "source"])
        for t, y in rows:
            w.writerow([t, y, "synthetic-demo"])
    print(f"Wrote {len(rows)} rows to {out}")


if __name__ == "__main__":
    main()
