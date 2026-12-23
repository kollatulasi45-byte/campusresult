import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AuthSessionUser, PublishedSemesterResult } from '../types/campus';
import { ASSETS } from './assets';

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 200;
    canvas.height = img.naturalHeight || 200;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export async function downloadMarksMemoPdf(
  session: AuthSessionUser,
  result: PublishedSemesterResult
): Promise<void> {
  if (!result.verification_code || !result.published_at) {
    throw new Error('Only officially published and verified results can be exported as a marks memo.');
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Outer institutional frame
  doc.setDrawColor(23, 59, 104);
  doc.setLineWidth(0.8);
  doc.rect(8, 8, pageWidth - 16, doc.internal.pageSize.getHeight() - 16);
  doc.setLineWidth(0.25);
  doc.rect(10, 10, pageWidth - 20, doc.internal.pageSize.getHeight() - 20);

  // Crest logo
  const logoData = await loadImageAsDataUrl(ASSETS.crestLogo);
  if (logoData) {
    doc.addImage(logoData, 'PNG', margin + 2, 15, 20, 20);
  }

  // Header Institution Info
  doc.setTextColor(23, 59, 104);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(session.institution.name.toUpperCase(), pageWidth / 2 + 6, 20, { align: 'center', maxWidth: 145 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(session.institution.affiliation, pageWidth / 2 + 6, 26, { align: 'center' });
  doc.text(session.institution.address, pageWidth / 2 + 6, 30.5, { align: 'center' });

  // Title ribbon
  doc.setFillColor(23, 59, 104);
  doc.rect(margin, 39, pageWidth - margin * 2, 9, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('OFFICIAL STATEMENT OF MARKS (PROVISIONAL DIGITAL MEMO)', pageWidth / 2, 45, { align: 'center' });

  // Student Information Box
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(245, 247, 250);
  doc.rect(margin, 53, pageWidth - margin * 2, 30, 'FD');

  const leftX = margin + 4;
  const midX = pageWidth / 2 + 4;
  doc.setTextColor(23, 43, 77);
  doc.setFontSize(8.8);

  const infoPair = (x: number, y: number, label: string, value: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(`${label}:`, x, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(value, x + 30, y);
  };

  infoPair(leftX, 60, 'Student Name', session.profile.full_name);
  infoPair(leftX, 66.5, 'Roll Number', session.student?.roll_number || session.profile.identifier);
  infoPair(leftX, 73, 'Department', session.student?.department_name || 'Engineering');
  infoPair(leftX, 79.5, 'Academic Year', result.academic_year_label);

  infoPair(midX, 60, 'Hall Ticket No', session.student?.hall_ticket_number || '-');
  infoPair(midX, 66.5, 'Semester', result.semester_label);
  infoPair(midX, 73, 'Examination', result.exam_type === 'regular' ? 'Regular End-Sem' : 'Supplementary');
  infoPair(midX, 79.5, 'Verification No', result.verification_code);

  // Subject-wise Marks Table
  autoTable(doc, {
    startY: 88,
    margin: { left: margin, right: margin },
    head: [['Code', 'Subject Name', 'Internal', 'External', 'Total', 'Credits', 'Grade', 'GP', 'Status']],
    body: result.subjects.map((sub) => [
      sub.subject_code,
      sub.subject_name,
      `${sub.internal_marks}/${sub.internal_max}`,
      `${sub.external_marks}/${sub.external_max}`,
      `${sub.total_marks}/${sub.max_marks}`,
      sub.credits.toFixed(1),
      sub.grade,
      sub.grade_points.toFixed(1),
      sub.result_status,
    ]),
    styles: {
      fontSize: 8.2,
      cellPadding: 3,
      textColor: [23, 43, 77],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [55, 120, 213],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 19, halign: 'left' },
      1: { cellWidth: 55, halign: 'left' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
      6: { halign: 'center', fontStyle: 'bold' },
      7: { halign: 'right' },
      8: { halign: 'center', fontStyle: 'bold' },
    },
    didParseCell(hookData) {
      if (hookData.section === 'body' && hookData.column.index === 8) {
        const text = String(hookData.cell.raw);
        if (text === 'PASS') {
          hookData.cell.styles.textColor = [25, 168, 117];
        } else {
          hookData.cell.styles.textColor = [220, 69, 69];
        }
      }
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 170;

  // Summary Block
  const summaryY = finalY + 8;
  doc.setFillColor(245, 247, 250);
  doc.setDrawColor(23, 59, 104);
  doc.setLineWidth(0.3);
  doc.rect(margin, summaryY, pageWidth - margin * 2, 22, 'FD');

  const boxWidth = (pageWidth - margin * 2) / 5;
  const metrics = [
    { label: 'SEMESTER SGPA', value: result.sgpa.toFixed(session.institution.sgpa_rounding_decimals) },
    { label: 'CUMULATIVE CGPA', value: result.cumulative_cgpa.toFixed(session.institution.sgpa_rounding_decimals) },
    { label: 'CREDITS EARNED', value: `${result.earned_credits} / ${result.total_credits}` },
    { label: 'BACKLOGS', value: String(result.backlog_count) },
    { label: 'RESULT STATUS', value: result.pass_status },
  ];

  metrics.forEach((m, idx) => {
    const cx = margin + boxWidth * idx + boxWidth / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(m.label, cx, summaryY + 7.5, { align: 'center' });

    doc.setFontSize(12);
    if (m.label === 'RESULT STATUS') {
      doc.setTextColor(m.value === 'PASS' ? 25 : 220, m.value === 'PASS' ? 168 : 69, m.value === 'PASS' ? 117 : 69);
    } else {
      doc.setTextColor(23, 59, 104);
    }
    doc.text(m.value, cx, summaryY + 15.5, { align: 'center' });
  });

  // Calculation policy footnote
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Grading Scale: ${session.institution.grading_scale_name}  |  SGPA = Sum(Credits × Grade Points) / Total Credits`,
    margin,
    summaryY + 29
  );
  doc.text(
    `Official Publication Date: ${new Date(result.published_at).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })}`,
    margin,
    summaryY + 34
  );

  // Signatures
  const sigY = 258;
  doc.setDrawColor(148, 163, 184);
  doc.line(margin + 6, sigY, margin + 62, sigY);
  doc.line(pageWidth - margin - 62, sigY, pageWidth - margin - 6, sigY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(23, 43, 77);
  doc.text('Digitally Verified Document', margin + 34, sigY + 5, { align: 'center' });
  doc.text(session.institution.controller_name, pageWidth - margin - 34, sigY + 5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Ref: ${result.verification_code}`, margin + 34, sigY + 9.5, { align: 'center' });
  doc.text('Controller of Examinations', pageWidth - margin - 34, sigY + 9.5, { align: 'center' });

  // Bottom disclaimer
  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text(
    'This is an official computer-generated digital marks memo issued by CampusResults.',
    pageWidth / 2,
    277,
    { align: 'center' }
  );

  const safeRoll = (session.student?.roll_number || session.profile.identifier).replace(/[^a-zA-Z0-9_-]/g, '');
  doc.save(`CampusResults_Memo_${safeRoll}_Sem${result.semester_number}.pdf`);
}
