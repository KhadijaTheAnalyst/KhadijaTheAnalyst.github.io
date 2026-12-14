# Credit-Card Fraud Detection: classic ML vs. deep learning

Case study: [fraud-detection-analysis.html](../fraud-detection-analysis.html)

Nine models compared on the public ULB / Worldline credit-card fraud dataset (284,807 transactions, 492 fraud),
using a chronological split (train on the past, test on the final ~9 hours).

| Family | Models |
|---|---|
| Unsupervised | Isolation Forest, Autoencoder |
| Supervised | Logistic Regression, Random Forest, Gradient Boosting |
| Deep learning | MLP, 1D CNN, GRU (RNN) |
| Ensemble | Rank average of RF + GB + MLP |

## Run it

```bash
pip install pandas scikit-learn torch matplotlib scipy jupyter
jupyter nbconvert --to notebook --execute fraud_detection.ipynb
```

The notebook downloads `creditcard.csv` (~150 MB) on first run. Results are exported to `results/fraud_results.json`,
which the case-study page reads.
