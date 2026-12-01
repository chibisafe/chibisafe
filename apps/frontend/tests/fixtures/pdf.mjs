// A complete single-page PDF, including byte offsets, for native viewer checks.
const contents = 'BT /F1 24 Tf 50 540 Td (Chibisafe PDF preview) Tj ET';
const objects = [
	'<< /Type /Catalog /Pages 2 0 R >>',
	'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
	'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 650] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
	'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
	`<< /Length ${Buffer.byteLength(contents)} >>\nstream\n${contents}\nendstream`
];
let document = '%PDF-1.4\n';
const offsets = [];
for (const [index, object] of objects.entries()) {
	offsets.push(Buffer.byteLength(document));
	document += `${index + 1} 0 obj\n${object}\nendobj\n`;
}
const xref = Buffer.byteLength(document);
document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
document += offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
export const pdfFixture = Buffer.from(document);
