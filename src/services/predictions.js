// Saves scored students as rows of `predictions` (the shape is described in scoring.js).

// items: [{ studentId, recordId, scored }] where scored comes from scoreRecord().
export async function storePredictions(db, items, { modelVersionId, createdBy = null }) {
  if (items.length === 0) return 0;
  const result = await db.query(
    `INSERT INTO predictions (student_id, record_id, model_version_id, risk_level, probabilities,
       top_factors, recommendations, low_confidence, created_by)
     SELECT t.student_id, t.record_id, $2::int, t.risk_level, t.probabilities, t.top_factors,
            t.recommendations, t.low_confidence, $3::int
     FROM jsonb_to_recordset($1::jsonb)
       AS t(student_id int, record_id int, risk_level text, probabilities jsonb, top_factors jsonb,
            recommendations jsonb, low_confidence boolean)`,
    [
      JSON.stringify(
        items.map(({ studentId, recordId, scored }) => ({
          student_id: studentId,
          record_id: recordId,
          risk_level: scored.riskLevel,
          probabilities: scored.probabilities,
          top_factors: scored.topFactors,
          recommendations: scored.recommendations,
          low_confidence: scored.lowConfidence,
        })),
      ),
      modelVersionId,
      createdBy,
    ],
  );
  return result.rowCount;
}
