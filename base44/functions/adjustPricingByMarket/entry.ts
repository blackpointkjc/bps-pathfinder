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

    // Fetch all courses
    const courses = await base44.asServiceRole.entities.Course.list();
    
    if (!courses.length) {
      return Response.json({ recommendations: [], message: 'No courses found' });
    }

    // Format course data for LLM analysis
    const courseData = courses.map(c => ({
      code: c.course_code,
      title: c.course_title,
      category: c.category,
      currentPrice: c.price,
      duration: c.duration
    }));

    // Deterministic, explainable price suggestions only. No AI integrations,
    // market scraping or automatic price changes. Reference bands are estimates
    // from the company's previous configuration, not verified live market rates.
    const bands:Record<string,[number,number]>={
      entry_level:[75,150],in_service:[35,75],additional:[50,150]
    };
    const recommendations=courseData.map(course=>{
      const price=Number(course.currentPrice)||0;
      const [low,high]=bands[course.category]||[50,150];
      const recommendedPrice=price<low?low:price>high?high:price;
      const action=price<low?'increase':price>high?'decrease':'maintain';
      return {courseCode:course.code,currentPrice:price,recommendedPrice,
        action,reason:action==='maintain'?'Current price is within the reference range.':'Price falls outside the company reference range; manual review recommended.',
        competitiveNotes:'Rule-based guidance, not live competitor research. Approve changes manually.'};
    });
    const analysis={
      recommendations,
      marketInsights:'Reference pricing rules only. No live market data or AI integration used.',
      strategyNotes:'Review course costs and local competitor prices before approving a change.'
    };

    // Enrich recommendations with course IDs and titles
    const enrichedRecommendations = analysis.recommendations.map(rec => {
      const course = courses.find(c => c.course_code === rec.courseCode);
      return {
        ...rec,
        courseId: course?.id,
        courseTitle: course?.course_title,
        potentialRevenue: rec.recommendedPrice * (course?.seats_available || 20)
      };
    });

    return Response.json({
      recommendations: enrichedRecommendations,
      marketInsights: analysis.marketInsights,
      strategyNotes: analysis.strategyNotes,
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Market adjustment error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});