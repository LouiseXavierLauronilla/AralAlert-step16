// Multinomial (softmax) Logistic Regression: the simple baseline the Random
// Forest has to beat.
//
// Each class c gets a score w_c · x + b_c. Softmax turns the scores into
// probabilities that add up to 1. Training is plain batch gradient descent on
// the cross-entropy loss with a small L2 penalty, starting from all zeros, so
// it gives the same model every time. Inputs must already be standardized.

function softmax(scores) {
  const max = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - max));
  const total = exps.reduce((s, e) => s + e, 0);
  return exps.map((e) => e / total);
}

function scoresFor(model, row) {
  return model.weights.map((w, c) => model.bias[c] + w.reduce((s, wj, j) => s + wj * row[j], 0));
}

export function trainLogistic(X, y, { nClasses, epochs = 500, learningRate = 0.5, l2 = 1e-4 }) {
  const n = X.length;
  const d = X[0].length;
  const model = {
    weights: Array.from({ length: nClasses }, () => new Array(d).fill(0)),
    bias: new Array(nClasses).fill(0),
  };

  for (let epoch = 0; epoch < epochs; epoch++) {
    const gradW = Array.from({ length: nClasses }, () => new Array(d).fill(0));
    const gradB = new Array(nClasses).fill(0);

    for (let i = 0; i < n; i++) {
      const p = softmax(scoresFor(model, X[i]));
      for (let c = 0; c < nClasses; c++) {
        const error = p[c] - (y[i] === c ? 1 : 0);
        gradB[c] += error;
        for (let j = 0; j < d; j++) gradW[c][j] += error * X[i][j];
      }
    }

    for (let c = 0; c < nClasses; c++) {
      model.bias[c] -= (learningRate * gradB[c]) / n;
      for (let j = 0; j < d; j++) {
        const grad = gradW[c][j] / n + l2 * model.weights[c][j];
        model.weights[c][j] -= learningRate * grad;
      }
    }
  }
  return model;
}

export function probabilitiesLogistic(model, X) {
  return X.map((row) => softmax(scoresFor(model, row)));
}

export function predictLogistic(model, X) {
  return probabilitiesLogistic(model, X).map((p) => p.indexOf(Math.max(...p)));
}
