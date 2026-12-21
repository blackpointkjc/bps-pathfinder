import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user || user.role !== 'admin') {
      return Response.json({ error: 'Admin access required' }, { status: 403 });
    }

    const courses = [
      // Entry Level
      { course_code: '01E', course_title: 'Security Officer Course Subjects', category: 'entry_level', price: 450, duration: '40 hours' },
      { course_code: '02E', course_title: 'Private Investigator', category: 'entry_level', price: 550, duration: '40 hours' },
      { course_code: '05E', course_title: 'Armed Security Officer Arrest Authority', category: 'entry_level', price: 600, duration: '24 hours' },
      { course_code: '06E', course_title: 'Special Conservator of the Peace', category: 'entry_level', price: 500, duration: '32 hours' },
      { course_code: '07E', course_title: 'Handgun', category: 'entry_level', price: 350, duration: '16 hours' },
      { course_code: '08E', course_title: 'Shotgun', category: 'entry_level', price: 350, duration: '16 hours' },
      { course_code: '09E', course_title: 'Advanced Handgun', category: 'entry_level', price: 400, duration: '20 hours' },
      { course_code: '10E', course_title: 'Patrol Rifle', category: 'entry_level', price: 400, duration: '20 hours' },
      { course_code: '12E', course_title: 'Compliance Agent Entry-Level Training', category: 'entry_level', price: 480, duration: '40 hours' },
      { course_code: '13E', course_title: 'General Instructor Entry-Level', category: 'entry_level', price: 520, duration: '24 hours' },
      { course_code: '14E', course_title: 'Firearms Instructor Entry Level', category: 'entry_level', price: 600, duration: '32 hours' },
      { course_code: '32E', course_title: 'Personal Protection Specialist Entry-Level', category: 'entry_level', price: 520, duration: '32 hours' },
      { course_code: '40E', course_title: 'Bail Bondsmen', category: 'entry_level', price: 450, duration: '16 hours' },
      { course_code: '44E', course_title: 'Bail Enforcement Agent', category: 'entry_level', price: 500, duration: '24 hours' },
      { course_code: '75E', course_title: 'Security Officer Handgun', category: 'entry_level', price: 350, duration: '16 hours' },
      // In-Service
      { course_code: '01I', course_title: 'Security Officer In-service', category: 'in_service', price: 200, duration: '8 hours' },
      { course_code: '02I', course_title: 'Private Investigator In-Service Training', category: 'in_service', price: 250, duration: '8 hours' },
      { course_code: '06I', course_title: 'SCOP In-Service', category: 'in_service', price: 200, duration: '8 hours' },
      { course_code: '07R', course_title: 'Handgun', category: 'in_service', price: 175, duration: '8 hours' },
      { course_code: '08R', course_title: 'Shotgun', category: 'in_service', price: 175, duration: '8 hours' },
      { course_code: '09R', course_title: 'Advanced Handgun', category: 'in_service', price: 200, duration: '8 hours' },
      { course_code: '10R', course_title: 'Patrol Rifle', category: 'in_service', price: 200, duration: '8 hours' },
      { course_code: '13I', course_title: 'Instructor Development In-Service', category: 'in_service', price: 250, duration: '8 hours' },
      { course_code: '14I', course_title: 'Firearms Instructor In-Service', category: 'in_service', price: 275, duration: '8 hours' },
      { course_code: '32I', course_title: 'Personal Protection Specialist In-Service', category: 'in_service', price: 225, duration: '8 hours' },
      { course_code: '44I', course_title: 'Bail Enforcement Agent In-Service', category: 'in_service', price: 200, duration: '8 hours' },
      // Additional
      { course_code: 'FA', course_title: 'First Aid', category: 'additional', price: 100, duration: '4 hours' },
      { course_code: 'HC', course_title: 'Handcuffing', category: 'additional', price: 75, duration: '2 hours' },
      { course_code: 'TT', course_title: 'Taser Training', category: 'additional', price: 150, duration: '4 hours' }
    ];

    const results = await base44.entities.Course.bulkCreate(courses.map(c => ({
      ...c,
      active: true,
      visible_on_sales_page: true
    })));

    return Response.json({ 
      success: true,
      created: results.length,
      message: `Created ${results.length} courses`
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});