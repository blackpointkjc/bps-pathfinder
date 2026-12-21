import { createClientFromRequest } from 'npm:@base44/sdk@0.8.23';

const trainingModules = [
  'Orientation / Onboarding',
  'Roles and Responsibilities',
  'Code of Conduct and Ethics',
  'Uniform and Appearance Standards',
  'Customer Service and Professionalism',
  'Communication Skills (Radio and Verbal)',
  'Report Writing (Daily Activity Reports, Incident Reports)',
  'Patrol Procedures (Foot and Vehicle)',
  'Access Control (Visitors, Badges, Entry Points)',
  'Observation and Awareness Skills',
  'Suspicious Activity Recognition',
  'Conflict Resolution',
  'De-escalation Techniques',
  'Emergency Procedures (Fire, Medical, Evacuation)',
  'Basic First Aid and CPR Awareness',
  'Fire Safety and Fire Extinguisher Use',
  'Active Shooter Awareness',
  'Workplace Safety and Hazard Awareness',
  'Incident Response and Documentation',
  'Trespassing and Property Rules',
  'Use of Force Awareness (Basic Understanding)',
  'Teamwork and Chain of Command',
  'Time Management and Post Responsibilities'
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
    const existingTitles = new Set(existing.map(c => c.course_title));

    // Filter out modules that already exist
    const newModules = trainingModules.filter(m => !existingTitles.has(m));

    if (newModules.length === 0) {
      return Response.json({ 
        success: true, 
        message: 'All training modules already exist',
        totalCourses: existing.length,
        newModulesAdded: 0
      });
    }

    // Create new training modules as courses
    const modulesToCreate = newModules.map((module, index) => ({
      course_code: `BSOT-${String(index + 1).padStart(2, '0')}`,
      course_title: module,
      category: 'additional',
      price: 0,
      active: true,
      visible_on_sales_page: true
    }));

    await base44.asServiceRole.entities.Course.bulkCreate(modulesToCreate);

    return Response.json({ 
      success: true, 
      message: `Successfully added ${newModules.length} training modules`,
      newModulesAdded: newModules.length,
      totalCourses: existing.length + newModules.length,
      modules: newModules
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});