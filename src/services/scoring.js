// Scores one student: the risk level and probabilities from the model, the top 3
// reasons, and the suggested actions. This is the shape saved in `predictions`:
//
//   riskLevel        'Excellent' | 'Good' | 'Average' | 'At-Risk'
//   probabilities    { Excellent, Good, Average, 'At-Risk' }, shares that add up to 1
//   topFactors       up to 3 of { feature, label, value, reference, direction, text }
//   recommendations  1 to 3 of { feature | null, text, interventionType }
//   lowConfidence    true when the midterm grade was blank

import { topReasons } from '../ml/explain.js';
import { SUBJECT } from '../ml/subject.js';
import { suggestActions } from './recommendations.js';

export function scoreRecord(model, record) {
  const prediction = model.predict(record);
  const topFactors = topReasons(model.bundle, record, { riskLevel: prediction.riskLevel });
  // The subject the model was trained for. A model file from before subjects (version 1)
  // names none, so it gets the system's one subject.
  const subject = model.bundle.subject ?? SUBJECT;
  return {
    riskLevel: prediction.riskLevel,
    probabilities: prediction.probabilities,
    lowConfidence: prediction.lowConfidence,
    topFactors,
    recommendations: suggestActions({
      riskLevel: prediction.riskLevel,
      reasons: topFactors,
      subject,
    }),
  };
}
