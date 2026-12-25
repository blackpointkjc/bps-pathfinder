import { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GraduationCap, CheckCircle, User, ShieldAlert, Lock } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import TrainingModuleViewer from "../components/training/TrainingModuleViewer";
import { getCurrentDirectoryUser, invalidateAppDirectory } from '@/lib/appDirectory';
import {useAuth} from '@/lib/AuthContext';
import {portalReviewRole} from '@/lib/workspaceRolePreview';

export default function StudentPortal({ onboardingOnly = false }) {
  const [viewingModule, setViewingModule] = useState(null);
  const [completionNotes, setCompletionNotes] = useState("");
  const [profileForm, setProfileForm] = useState({});
  const [savingProfile, setSavingProfile] = useState(false);
  const queryClient = useQueryClient();
  const {user:actor}=useAuth();
  const adminReview=!onboardingOnly&&portalReviewRole(actor,'StudentPortal')==='student';

  const { data: user, isLoading: userLoading } = useQuery({
    queryKey: ['studentPortalIdentity',actor?.id],
    queryFn: async () => (await base44.auth.me()) || getCurrentDirectoryUser(),
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const roles = new Set([user?.role, ...(user?.additional_roles || [])].filter(Boolean).map(value => String(value).toLowerCase()));
  const isStudent = roles.has('student') || String(user?.user_type || '').toLowerCase() === 'student';
  const isPreview = adminReview||user?.__officer_preview === true;

  const { data: trainingModules = [] } = useQuery({
    queryKey: ['trainingModules'],
    queryFn: () => base44.entities.TrainingModule.list('-created_date'),
    enabled: isStudent||adminReview,
  });

  const { data: myCompletions = [] } = useQuery({
    queryKey: ['myTrainingCompletions', user?.email],
    queryFn: () => base44.entities.TrainingCompletion.filter({ officer_email: user.email }),
    enabled: !!user?.email && isStudent && !adminReview,
  });

  const completeTrainingMutation = useMutation({
    mutationFn: async ({ moduleId, moduleTitle, quizScore }) => {
      if (isPreview) throw new Error('Student preview is read-only.');
      const existing = myCompletions.find(c => c.training_module_id === moduleId);
      if (existing) {
        await base44.entities.TrainingCompletion.update(existing.id, {
          completed: true,
          completion_date: new Date().toISOString(),
          notes: completionNotes,
          quiz_score: quizScore,
          quiz_attempts: (existing.quiz_attempts || 0) + 1,
        });
      } else {
        await base44.entities.TrainingCompletion.create({
          training_module_id: moduleId,
          training_title: moduleTitle,
          officer_email: user.email,
          officer_name: `${user.first_name || ''} ${user.last_name || ''}`.trim(),
          completed: true,
          completion_date: new Date().toISOString(),
          notes: completionNotes,
          quiz_score: quizScore,
          quiz_attempts: 1,
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myTrainingCompletions'] });
      setViewingModule(null);
      setCompletionNotes("");
      toast.success("Training completed!");
    },
  });

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (isPreview) {
      toast.info('Student preview is read-only.');
      return;
    }
    setSavingProfile(true);
    try {
    await base44.auth.updateMe(profileForm);
    if (onboardingOnly) {
      const submission = await base44.functions.invoke('submitStudentRegistration', {});
      const submitted = submission?.data || submission || {};
      if (!submitted.success) throw new Error(submitted.error || 'Registration not verified');
    }
    invalidateAppDirectory();
    queryClient.invalidateQueries({ queryKey: ['currentUser'] });
    setSavingProfile(false);
    toast.success(onboardingOnly ? 'Student identity profile saved. Await trainer review.' : 'Profile saved! You can now access your training.');
    } catch (error) {
      toast.error(error?.response?.data?.error || error?.message || 'Profile could not be saved');
      setSavingProfile(false);
    }
  };

  if (userLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="w-8 h-8 border-4 border-violet-200 border-t-violet-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!isStudent && !onboardingOnly && !adminReview) {
    return (
      <div className="p-8 text-center">
        <ShieldAlert className="w-16 h-16 mx-auto mb-4 text-slate-400" />
        <h2 className="text-2xl font-bold text-slate-900 mb-2">Access Denied</h2>
        <p className="text-slate-600">You don't have the Student role. Contact your administrator.</p>
      </div>
    );
  }

  // Student intake is permitted before account approval, but coursework is not.
  // Reuse the existing authenticated Student Portal identity form without
  // granting the pending person a Student role or any course permissions.
  if (onboardingOnly && isStudent) {
    return <div className="rounded-xl border border-amber-600/40 bg-slate-900 p-6 text-amber-200">Your training account has already been activated. Please refresh to enter your student dashboard.</div>;
  }

  // Profile gate — required fields before class access
  const profileComplete = adminReview||(user?.first_name && user?.last_name && user?.date_of_birth && user?.ssn && user?.dcjs_number);

  if (onboardingOnly && profileComplete) {
    const submitCompletedRegistration = async () => {
      setSavingProfile(true);
      try {
        const response = await base44.functions.invoke('submitStudentRegistration', {});
        const result = response?.data || response || {};
        if (!result.success) throw new Error(result.error || 'Registration could not be submitted');
        toast.success('Registration submitted for trainer review');
      } catch(error) {toast.error(error?.response?.data?.error || error.message || 'Submission failed');}
      finally {setSavingProfile(false);}
    };
    return <div className="mx-auto max-w-2xl rounded-2xl border border-amber-500/40 bg-slate-900 p-6 text-slate-100">
      <h2 className="text-xl font-bold text-amber-300">Student profile received</h2>
      <p className="mt-3 text-sm">Your student profile has been saved. Submit your registration for trainer review. Your courses will become available after your enrollment is approved.</p>
      <button type="button" disabled={savingProfile} onClick={submitCompletedRegistration} className="mt-4 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white">{savingProfile ? 'Submitting…' : 'Submit Registration for Review'}</button>
    </div>;
  }

  if (!profileComplete && isPreview) {
    return (
      <div className="min-h-full bg-[#080d16] p-4 text-white md:p-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-amber-500/40 bg-amber-950/20 p-6">
          <div className="text-[10px] font-black uppercase tracking-[.18em] text-amber-300">Student Account Preview</div>
          <h2 className="mt-2 text-2xl font-black">{user?.first_name || ''} {user?.last_name || ''}</h2>
          <p className="mt-2 text-sm text-slate-300">This student has not completed the required profile fields yet. Preview mode is read-only, so Pathfinder will not edit the student's profile from the administrator session.</p>
        </div>
      </div>
    );
  }

  if (!profileComplete) {
    return (
      <div className="min-h-screen bg-violet-50 flex items-center justify-center p-4">
        <Card className="w-full max-w-lg shadow-xl border-violet-200">
          <CardHeader className="text-center border-b border-violet-100 pb-4">
            <div className="w-14 h-14 bg-violet-600 rounded-full flex items-center justify-center mx-auto mb-3">
              <User className="w-7 h-7 text-white" />
            </div>
            <CardTitle className="text-2xl text-violet-900">Complete Your Profile</CardTitle>
            <p className="text-slate-500 text-sm mt-1">Before you can access your training courses, you must complete your student profile.</p>
          </CardHeader>
          <CardContent className="pt-6">
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-5 flex gap-2 items-start">
              <Lock className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
              <p className="text-sm text-amber-800">All fields below are required to unlock your training portal.</p>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-slate-600">First Name *</Label>
                  <Input
                    required
                    defaultValue={user?.first_name || ""}
                    onChange={(e) => setProfileForm(p => ({ ...p, first_name: e.target.value }))}
                    placeholder="First name"
                  />
                </div>
                <div>
                  <Label className="text-xs text-slate-600">Last Name *</Label>
                  <Input
                    required
                    defaultValue={user?.last_name || ""}
                    onChange={(e) => setProfileForm(p => ({ ...p, last_name: e.target.value }))}
                    placeholder="Last name"
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs text-slate-600">Date of Birth *</Label>
                <Input
                  type="date"
                  required
                  defaultValue={user?.date_of_birth || ""}
                  onChange={(e) => setProfileForm(p => ({ ...p, date_of_birth: e.target.value }))}
                />
              </div>
              <div>
                <Label className="text-xs text-slate-600">Social Security Number *</Label>
                <Input
                  required
                  placeholder="XXX-XX-XXXX"
                  defaultValue={user?.ssn || ""}
                  onChange={(e) => setProfileForm(p => ({ ...p, ssn: e.target.value }))}
                />
              </div>
              <div>
                <Label className="text-xs text-slate-600">DCJS Number *</Label>
                <Input
                  required
                  placeholder="DCJS number"
                  defaultValue={user?.dcjs_number || ""}
                  onChange={(e) => setProfileForm(p => ({ ...p, dcjs_number: e.target.value }))}
                />
              </div>
              <Button type="submit" disabled={savingProfile} className="w-full bg-violet-600 hover:bg-violet-700 mt-2">
                {savingProfile ? "Saving..." : "Save Profile & Access Training"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Get assigned modules
  const assignedModules = trainingModules.filter(module => {
    if (!module.active) return false;
    if(adminReview)return !module.assigned_to?.length&&!module.assigned_divisions?.length&&(!module.assigned_ranks?.length||module.assigned_ranks.some(rank=>String(rank).toLowerCase()==='student'));
    if (module.assigned_to?.includes(user.email)) return true;
    if (module.assigned_divisions?.includes(user.division)) return true;
    if (module.assigned_ranks?.includes(user.rank)) return true;
    if ((!module.assigned_to || module.assigned_to.length === 0) &&
        (!module.assigned_divisions || module.assigned_divisions.length === 0) &&
        (!module.assigned_ranks || module.assigned_ranks.length === 0)) return true;
    return false;
  });

  const completedModules = adminReview?[]:assignedModules.filter(m => myCompletions.some(c => c.training_module_id === m.id && c.completed));
  const pendingModules = adminReview?assignedModules:assignedModules.filter(m => !myCompletions.some(c => c.training_module_id === m.id && c.completed));

  return (
    <div className="min-h-full bg-gradient-to-b from-violet-50 via-slate-50 to-white p-4 md:p-8">
      <div className="mx-auto max-w-6xl space-y-7">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 bg-gradient-to-br from-violet-700 to-indigo-800 rounded-2xl flex items-center justify-center shadow-lg">
            <GraduationCap className="w-7 h-7 text-white" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-violet-500 mb-0.5">Black Point Protection</p>
            <h1 className="text-2xl font-black text-slate-900 md:text-3xl">Student Learning Dashboard</h1>
            <p className="text-slate-500 text-sm">{adminReview?'Preview of general student courses. No individual student progress or profile is loaded.':('Welcome back, '+user?.first_name+'. Your courses, progress, and completed learning are all here.')}</p>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-3">
          <Card className="border-none shadow-sm bg-amber-50">
            <CardContent className="p-4 text-center">
              <p className="text-3xl font-bold text-amber-600">{pendingModules.length}</p>
              <p className="text-xs text-slate-600 mt-1">Pending</p>
            </CardContent>
          </Card>
          <Card className="border-none shadow-sm bg-green-50">
            <CardContent className="p-4 text-center">
              <p className="text-3xl font-bold text-green-600">{completedModules.length}</p>
              <p className="text-xs text-slate-600 mt-1">Completed</p>
            </CardContent>
          </Card>
          <Card className="border-none shadow-sm bg-violet-50">
            <CardContent className="p-4 text-center">
              <p className="text-3xl font-bold text-violet-600">{assignedModules.length}</p>
              <p className="text-xs text-slate-600 mt-1">Total Assigned</p>
            </CardContent>
          </Card>
        </div>

        {/* Pending */}
        {pendingModules.length > 0 && (
          <div>
            <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">
              <div className="w-2 h-5 bg-amber-500 rounded-full" />
              Pending Training
            </h2>
            <div className="grid md:grid-cols-2 gap-4">
              {pendingModules.map(module => (
                <Card key={module.id} className="border border-slate-200 shadow-sm hover:shadow-md transition-all">
                  <div className={`h-1.5 ${module.required ? 'bg-red-500' : 'bg-amber-400'}`} />
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 bg-gradient-to-br from-violet-500 to-purple-600 rounded-lg flex items-center justify-center flex-shrink-0">
                        <GraduationCap className="w-5 h-5 text-white" />
                      </div>
                      <div className="flex-1">
                        <h3 className="font-semibold text-slate-900">{module.title}</h3>
                        <p className="text-xs text-slate-500 mt-0.5 capitalize">{module.category?.replace(/_/g, ' ')}</p>
                      </div>
                      {module.required && <Badge className="bg-red-600 text-white text-xs">Required</Badge>}
                    </div>
                    <p className="text-sm text-slate-600 line-clamp-2">{module.description}</p>
                    {module.training_category === 'dcjs' && (
                      <Badge className="bg-blue-100 text-blue-800 text-xs">DCJS Training</Badge>
                    )}
                    <Button onClick={() => setViewingModule(module)} className="w-full bg-gradient-to-r from-violet-600 to-purple-600 text-white" size="sm">
                      {adminReview?'Review training':'Start Training →'}
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Completed */}
        {completedModules.length > 0 && (
          <div>
            <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">
              <div className="w-2 h-5 bg-green-500 rounded-full" />
              Completed
            </h2>
            <div className="grid md:grid-cols-2 gap-4">
              {completedModules.map(module => {
                const completion = myCompletions.find(c => c.training_module_id === module.id && c.completed);
                return (
                  <Card key={module.id} className="border border-green-200 bg-green-50">
                    <CardContent className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-green-600 rounded-lg flex items-center justify-center flex-shrink-0">
                          <CheckCircle className="w-5 h-5 text-white" />
                        </div>
                        <div>
                          <h3 className="font-semibold text-slate-900">{module.title}</h3>
                          <p className="text-xs text-green-700 font-medium">
                            Completed {format(new Date(completion.completion_date), 'MMM d, yyyy')}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        {assignedModules.length === 0 && (
          <Card>
            <CardContent className="p-12 text-center text-slate-500">
              <GraduationCap className="w-12 h-12 mx-auto mb-3 text-slate-300" />
              <p>No training modules assigned yet. Check back soon!</p>
            </CardContent>
          </Card>
        )}
      </div>

      <Dialog open={!!viewingModule} onOpenChange={() => setViewingModule(null)}>
        <DialogContent className="max-w-5xl max-h-[95vh] overflow-hidden flex flex-col">
          <DialogHeader className="border-b pb-3 flex-shrink-0">
            <DialogTitle className="text-lg flex items-center gap-3">
              <div className="w-9 h-9 bg-gradient-to-br from-violet-500 to-purple-600 rounded-lg flex items-center justify-center flex-shrink-0">
                <GraduationCap className="w-4 h-4 text-white" />
              </div>
              <span className="truncate">{viewingModule?.title}</span>
            </DialogTitle>
          </DialogHeader>
          {viewingModule && (
            <div className="flex-1 overflow-y-auto py-4">
              <TrainingModuleViewer
                module={viewingModule}
                reviewOnly={adminReview}
                isPending={completeTrainingMutation.isPending}
                onComplete={({ notes, quizScore } = {}) => {
                  if(adminReview){setViewingModule(null);toast.info('Training review complete. No student credit was recorded.');return;}
                  setCompletionNotes(notes || "");
                  completeTrainingMutation.mutate({
                    moduleId: viewingModule.id,
                    moduleTitle: viewingModule.title,
                    quizScore,
                  });
                }}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}