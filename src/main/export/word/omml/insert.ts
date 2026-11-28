import { ImportedXmlComponent, type ParagraphChild } from 'docx';

interface XmlView {
  rootKey: string | undefined;
  root: unknown[];
}

function asView(component: ImportedXmlComponent): XmlView {
  return component as unknown as XmlView;
}

/** Insert the math tree Word accepts: the `m:oMath` or `m:oMathPara` child, not the wrapper name `undefined`. */
export function mathParagraphChild(omml: string): ParagraphChild {
  const parsed = ImportedXmlComponent.fromXmlString(omml);
  const view = asView(parsed);
  if (view.rootKey === 'm:oMath' || view.rootKey === 'm:oMathPara') {
    return parsed as unknown as ParagraphChild;
  }
  for (const child of view.root) {
    if (!(child instanceof ImportedXmlComponent)) {
      continue;
    }
    const key = asView(child).rootKey;
    if (key === 'm:oMath' || key === 'm:oMathPara') {
      return child as unknown as ParagraphChild;
    }
  }
  throw new Error(`OMML did not produce m:oMath or m:oMathPara (got ${String(view.rootKey)})`);
}