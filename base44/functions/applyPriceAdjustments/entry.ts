import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    // Admin-only check
    if (user?.role !== 'admin') {
      return Response.json({ error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    const { adjustments } = await req.json();
    
    if (!Array.isArray(adjustments) || !adjustments.length) {
      return Response.json({ error: 'No adjustments provided' }, { status: 400 });
    }

    const results = [];
    const errors = [];

    for (const adjustment of adjustments) {
      try {
        await base44.asServiceRole.entities.Course.update(adjustment.courseId, {
          price: adjustment.newPrice
        });
        results.push({
          courseCode: adjustment.courseCode,
          courseTitle: adjustment.courseTitle,
          oldPrice: adjustment.oldPrice,
          newPrice: adjustment.newPrice,
          status: 'success'
        });
      } catch (err) {
        errors.push({
          courseCode: adjustment.courseCode,
          error: err.message
        });
      }
    }

    return Response.json({
      applied: results.length,
      failed: errors.length,
      results,
      errors: errors.length > 0 ? errors : undefined
    });
  } catch (error) {
    console.error('Apply adjustments error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});