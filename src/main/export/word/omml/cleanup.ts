/**
 * Post-conversion fixes for raw mathml2omml output (spike S-03, ADR-005).
 * Keeps Word equations editable and avoids known layout glitches.
 */

/** Move a summand that sits after an empty n-ary body into that body. */
function repairEmptyNaryOperand(omml: string): string {
  return omml.replace(
    /(<m:nary>[\s\S]*?)<m:e\s*\/>\s*<\/m:nary>\s*(<m:s(?:Sub|Sup|Pre|SubSup)>[\s\S]*?<\/m:s(?:Sub|Sup|Pre|SubSup)>)/,
    '$1<m:e>$2</m:e></m:nary>',
  );
}

/** Turn plain fence runs around a matrix into a stretchy delimiter. */
function repairMatrixFences(omml: string): string {
  return omml.replace(
    /<m:r><m:t[^>]*>\(<\/m:t><\/m:r>\s*(<m:m[\s\S]*?<\/m:m>)\s*<m:r><m:t[^>]*>\)<\/m:t><\/m:r>/,
    '<m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/></m:dPr><m:e>$1</m:e></m:d>',
  );
}

export function cleanupOmml(omml: string): string {
  let next = omml;
  next = repairEmptyNaryOperand(next);
  next = repairMatrixFences(next);
  return next;
}