import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { enrollmentId } = await req.json();

    if (!enrollmentId) {
      return Response.json({ error: 'Missing enrollmentId' }, { status: 400 });
    }

    // Fetch enrollment details
    const enrollment = await base44.entities.Enrollment.get(enrollmentId);

    if (!enrollment) {
      return Response.json({ error: 'Enrollment not found' }, { status: 404 });
    }

    // Parse courses
    let courses = [];
    if (enrollment.course_ids) {
      try {
        courses = enrollment.course_ids.split(',').filter(c => c.trim());
      } catch (e) {
        console.error('Failed to parse courses:', e);
      }
    }

    // Generate invoice HTML
    const invoiceHTML = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <style>
          body { font-family: Arial, sans-serif; color: #333; }
          .container { max-width: 800px; margin: 0 auto; padding: 20px; }
          .header { border-bottom: 2px solid #1a1a1a; margin-bottom: 30px; padding-bottom: 20px; }
          .company-name { font-size: 28px; font-weight: bold; color: #1a1a1a; }
          .company-subtitle { color: #d97706; font-weight: bold; font-size: 14px; }
          .invoice-title { font-size: 24px; font-weight: bold; margin-bottom: 10px; }
          .invoice-details { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 30px; }
          .detail-block { }
          .detail-label { font-weight: bold; color: #666; font-size: 12px; }
          .detail-value { font-size: 14px; margin-top: 5px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 30px; }
          th { background-color: #f5f5f5; padding: 10px; text-align: left; font-weight: bold; border-bottom: 2px solid #ddd; }
          td { padding: 12px 10px; border-bottom: 1px solid #eee; }
          .total-row { font-weight: bold; font-size: 16px; }
          .total-cell { background-color: #f5f5f5; }
          .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #ddd; font-size: 12px; color: #666; }
          .status-badge { display: inline-block; padding: 5px 10px; border-radius: 3px; font-size: 12px; font-weight: bold; }
          .status-pending { background-color: #fef3c7; color: #92400e; }
          .status-paid { background-color: #d1fae5; color: #065f46; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <div class="company-name">BLACK<span style="color: #d97706;">POINT</span></div>
            <div class="company-subtitle">SECURITY SERVICES</div>
          </div>

          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 30px;">
            <div>
              <div class="invoice-title">INVOICE</div>
              <div class="detail-label">Order Number</div>
              <div class="detail-value" style="font-size: 18px; font-weight: bold; color: #d97706;">${enrollment.order_number}</div>
            </div>
            <div style="text-align: right;">
              <div class="detail-label">Invoice Date</div>
              <div class="detail-value">${new Date(enrollment.created_date).toLocaleDateString()}</div>
              <div class="detail-label" style="margin-top: 10px;">Status</div>
              <div class="status-badge ${enrollment.payment_status === 'completed' ? 'status-paid' : 'status-pending'}">
                ${enrollment.payment_status.toUpperCase()}
              </div>
            </div>
          </div>

          <div class="invoice-details">
            <div class="detail-block">
              <div class="detail-label">BILL TO</div>
              <div class="detail-value">${enrollment.first_name} ${enrollment.last_name}</div>
              <div class="detail-value">${enrollment.email}</div>
              <div class="detail-value">${enrollment.phone}</div>
              ${enrollment.company_name ? `<div class="detail-value">${enrollment.company_name}</div>` : ''}
            </div>
            <div class="detail-block">
              <div class="detail-label">DCJS INFORMATION</div>
              <div class="detail-value">DCJS #: ${enrollment.dcjs_number}</div>
              <div class="detail-value">Date of Birth: ${enrollment.date_of_birth}</div>
              <div class="detail-value">Attendance: ${enrollment.attendance_type === 'in_person' ? 'In-Person' : 'Online'}</div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Description</th>
                <th style="text-align: right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${courses.map(courseId => `
                <tr>
                  <td>${courseId}</td>
                  <td style="text-align: right;">-</td>
                </tr>
              `).join('')}
              <tr class="total-row">
                <td class="total-cell">TOTAL</td>
                <td class="total-cell" style="text-align: right;">$${enrollment.total_amount?.toFixed(2) || '0.00'}</td>
              </tr>
            </tbody>
          </table>

          <div class="footer">
            <p><strong>BlackPoint Security Services</strong></p>
            <p>DCJS Approved Training Provider</p>
            <p style="margin-top: 10px;">This invoice is for record keeping and tax purposes only.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    // Return HTML for printing/viewing
    return new Response(invoiceHTML, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8'
      }
    });
  } catch (error) {
    console.error('Invoice generation error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});