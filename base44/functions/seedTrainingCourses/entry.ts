import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

const coursesData = [
  // Entry Level Courses
  { code: '01E', title: 'Security Officer Course Subjects', category: 'entry_level' },
  { code: '02E', title: 'Private Investigator', category: 'entry_level' },
  { code: '05E', title: 'Armed Security Officer Arrest Authority', category: 'entry_level' },
  { code: '06E', title: 'Special Conservator of the Peace', category: 'entry_level' },
  { code: '07E', title: 'Handgun', category: 'entry_level' },
  { code: '08E', title: 'Shotgun', category: 'entry_level' },
  { code: '09E', title: 'Advanced Handgun', category: 'entry_level' },
  { code: '10E', title: 'Patrol Rifle', category: 'entry_level' },
  { code: '12E', title: 'Compliance Agent Entry-Level Training', category: 'entry_level' },
  { code: '13E', title: 'General Instructor Entry-Level', category: 'entry_level' },
  { code: '14E', title: 'Firearms Instructor Entry Level', category: 'entry_level' },
  { code: '32E', title: 'Personal Protection Specialist Entry-Level', category: 'entry_level' },
  { code: '40E', title: 'Bail Bondsmen', category: 'entry_level' },
  { code: '44E', title: 'Bail Enforcement Agent', category: 'entry_level' },
  { code: '75E', title: 'Security Officer Handgun', category: 'entry_level' },
  
  // In-Service Courses
  { code: '01I', title: 'Security Officer In-service', category: 'in_service' },
  { code: '02I', title: 'Private Investigator In-Service Training', category: 'in_service' },
  { code: '06I', title: 'SCOP In-Service', category: 'in_service' },
  { code: '07R', title: 'Handgun', category: 'in_service' },
  { code: '08R', title: 'Shotgun', category: 'in_service' },
  { code: '09R', title: 'Advanced Handgun', category: 'in_service' },
  { code: '10R', title: 'Patrol Rifle', category: 'in_service' },
  { code: '13I', title: 'Instructor Development In-Service', category: 'in_service' },
  { code: '14I', title: 'Firearms Instructor In-Service', category: 'in_service' },
  { code: '32I', title: 'Personal Protection Specialist In-Service', category: 'in_service' },
  { code: '44I', title: 'Bail Enforcement Agent In-Service', category: 'in_service' }
];

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user || user.role !== 'admin') {
      return Response.json({ error: 'Admin access required' }, { status: 403 });
    }

    // Check existing courses
    const existing = await base44.asServiceRole.entities.Course.list();
    const existingCodes = new Set(existing.map(c => c.course_code));

    // Filter out courses that already exist
    const newCourses = coursesData.filter(c => !existingCodes.has(c.code));

    if (newCourses.length === 0) {
      return Response.json({ 
        success: true, 
        message: 'All courses already exist',
        totalCourses: existing.length,
        newCoursesAdded: 0
      });
    }

    // Create new courses
    const coursesToCreate = newCourses.map(course => ({
      course_code: course.code,
      course_title: course.title,
      category: course.category,
      price: 0, // Default price - can be edited later
      active: true,
      visible_on_sales_page: true
    }));

    await base44.asServiceRole.entities.Course.bulkCreate(coursesToCreate);

    return Response.json({ 
      success: true, 
      message: `Successfully added ${newCourses.length} new courses`,
      newCoursesAdded: newCourses.length,
      totalCourses: existing.length + newCourses.length,
      courses: newCourses.map(c => `${c.code} - ${c.title}`)
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});