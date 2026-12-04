const PDF_NAME = /\.pdf$/i;
const SANMAR_ORIGIN = "https://www.sanmar.com";

function trim(value) {
  return String(value || "").trim();
}

function filenameFromValue(value) {
  const v = trim(value);
  if (!v) return "";
  if (PDF_NAME.test(v)) {
    try {
      return decodeURIComponent(v.split("/").pop().split("?")[0]);
    } catch {
      return v.split("/").pop().split("?")[0];
    }
  }
  return "";
}

export function decorationProductCode(decorationUrl) {
  const match = trim(decorationUrl).match(/\/p\/(\d+)(?:[/?]|$)/i);
  return match?.[1] || "";
}

function addDoc(docs, seen, doc) {
  const filename = filenameFromValue(doc.filename);
  const url = trim(doc.url);
  if (!filename && !url) return;
  const key = (filename || url).toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  docs.push({
    label: doc.label,
    filename: filename || `${doc.label.replace(/\s+/g, "")}.pdf`,
    url,
  });
}

/**
 * Every distinct per-style PDF we can name from the SanMar feed.
 * SPEC_SHEET and PRODUCT_MEASUREMENTS are the same filename on every
 * current EPDD row; decoration is a /p/{id}/ webpage whose PDF API works.
 */
export function collectProductPdfs(identity = {}) {
  const docs = [];
  const seen = new Set();
  const styleNumber = trim(identity.styleNumber);
  const productCode = decorationProductCode(identity.decorationSpecSheet);

  const specFilename =
    filenameFromValue(identity.specSheet) ||
    filenameFromValue(identity.productMeasurements) ||
    (styleNumber ? `SpecSheetMeasurements_${styleNumber}.pdf` : "");

  if (productCode && specFilename) {
    addDoc(docs, seen, {
      label: "Spec sheet",
      filename: specFilename,
      url: `${SANMAR_ORIGIN}/pdf/get-spec-sheet-measurement-pdf?productCode=${productCode}`,
    });
  } else if (specFilename) {
    addDoc(docs, seen, { label: "Spec sheet", filename: specFilename, url: "" });
  }

  if (productCode) {
    addDoc(docs, seen, {
      label: "Decoration spec sheet",
      filename: styleNumber ? `DecorationSpecSheet_${styleNumber}.pdf` : `DecorationSpecSheet_${productCode}.pdf`,
      url: `${SANMAR_ORIGIN}/pdf/get-decoration-spec-sheet-pdf?productCode=${productCode}`,
    });
  }

  return docs;
}
