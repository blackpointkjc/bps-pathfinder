import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (user?.role !== 'admin') {
      return Response.json({ error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    // Fetch all courses
    const allCourses = await base44.asServiceRole.entities.Course.list();

    // Group by course_code
    const grouped = {};
    allCourses.forEach(course => {
      if (!grouped[course.course_code]) {
        grouped[course.course_code] = [];
      }
      grouped[course.course_code].push(course);
    });

    // Find duplicates and delete them
    const deletedCount = {};
    for (const [courseCode, courses] of Object.entries(grouped)) {
      if (courses.length > 1) {
        // Keep first, delete rest
        const toDelete = courses.slice(1);
        deletedCount[courseCode] = toDelete.length;
        
        for (const course of toDelete) {
          await base44.asServiceRole.entities.Course.delete(course.id);
        }
      }
    }

    // Calculate total deleted
    const totalDeleted = Object.values(deletedCount).reduce((sum, count) => sum + count, 0);

    return Response.json({
      success: true,
      totalDeleted,
      deletedByCode: deletedCount,
      message: `Deleted ${totalDeleted} duplicate course(s)`
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});