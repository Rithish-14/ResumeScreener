import { useState, useEffect, useCallback } from 'react';
import { 
  collection, 
  addDoc, 
  query, 
  where, 
  onSnapshot, 
  orderBy, 
  deleteDoc, 
  doc, 
  Timestamp,
  getDocs,
  writeBatch
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, db, signInWithGoogle, logOut } from './lib/firebase';
import { extractText } from './lib/parser';
import { analyzeResume, ResumeAnalysis, getCareerCoachAdvice, CareerAdvice } from './lib/ai';
import { 
  Upload, 
  FileText, 
  Search, 
  Plus, 
  Trash2, 
  ChevronRight, 
  LogOut, 
  User as UserIcon,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Filter,
  ArrowUpDown,
  MapPin,
  Clock,
  DollarSign,
  Sparkles,
  BookOpen,
  Youtube,
  ExternalLink,
  GraduationCap
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useDropzone } from 'react-dropzone';
import { Toaster, toast } from 'sonner';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// Utility for tailwind classes
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

interface Job {
  id: string;
  title: string;
  description: string;
  type: 'Full-Time' | 'Internship';
  stipend?: string;
  duration?: string;
  location?: string;
  eligibility?: string;
  skillsRequired?: string[];
  createdAt: any;
  createdBy: string;
}

interface Resume extends ResumeAnalysis {
  id: string;
  fileName: string;
  jobId: string;
  createdAt: any;
  createdBy: string;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [view, setView] = useState<'landing' | 'hr' | 'candidate'>(() => {
    const saved = localStorage.getItem('recruitai_view');
    return (saved as any) || 'landing';
  });
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [isAddingJob, setIsAddingJob] = useState(false);
  const [isCommonUploadOpen, setIsCommonUploadOpen] = useState(false);
  const [commonUploadJobId, setCommonUploadJobId] = useState<string>('');
  const [newJob, setNewJob] = useState<{ 
    title: string; 
    description: string; 
    type: 'Full-Time' | 'Internship';
    stipend?: string;
    duration?: string;
    location?: string;
    eligibility?: string;
    skillsRequired?: string[];
  }>({ 
    title: '', 
    description: '', 
    type: 'Full-Time',
    stipend: '',
    duration: '',
    location: '',
    eligibility: '',
    skillsRequired: []
  });
  const [activePortal, setActivePortal] = useState<'Jobs' | 'Internships'>(() => {
    const saved = localStorage.getItem('recruitai_portal');
    return (saved as any) || 'Jobs';
  });
  const [isUploading, setIsUploading] = useState(false);
  const [jobSearchTerm, setJobSearchTerm] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'score' | 'date'>('score');
  const [careerAdvice, setCareerAdvice] = useState<CareerAdvice[]>([]);
  const [isCoachLoading, setIsCoachLoading] = useState(false);
  const [showCoach, setShowCoach] = useState(false);

  // Persistence Effects
  useEffect(() => {
    localStorage.setItem('recruitai_view', view);
  }, [view]);

  useEffect(() => {
    localStorage.setItem('recruitai_portal', activePortal);
  }, [activePortal]);

  // Ensure selectedJob matches active portal and exists in jobs list
  useEffect(() => {
    if (selectedJob && jobs.length > 0) {
      const jobInList = jobs.find(j => j.id === selectedJob.id);
      const jobType = selectedJob.type || 'Full-Time';
      const matchesPortal = activePortal === 'Jobs' 
        ? jobType === 'Full-Time' 
        : jobType === 'Internship';
      
      if (!jobInList || !matchesPortal) {
        const firstInPortal = jobs.find(j => {
          const t = j.type || 'Full-Time';
          return activePortal === 'Jobs' ? t === 'Full-Time' : t === 'Internship';
        });
        setSelectedJob(firstInPortal || null);
      }
    } else if (!selectedJob && jobs.length > 0) {
      const firstInPortal = jobs.find(j => {
        const t = j.type || 'Full-Time';
        return activePortal === 'Jobs' ? t === 'Full-Time' : t === 'Internship';
      });
      if (firstInPortal) {
        setSelectedJob(firstInPortal);
      }
    }
  }, [activePortal, jobs, selectedJob]);

  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const handleLogin = async () => {
    console.log('handleLogin called');
    setIsLoggingIn(true);
    try {
      await signInWithGoogle();
      console.log('Login success');
      toast.success('Successfully logged in');
    } catch (error: any) {
      console.error('Login error:', error);
      toast.error('Failed to login. Please try again.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logOut();
      setView('landing');
      toast.success('Logged out successfully');
    } catch (error: any) {
      console.error('Logout error:', error);
      toast.error('Failed to logout');
    }
  };

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      console.log('Auth state changed:', u ? u.email : 'null');
      setUser(u);
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // Jobs Listener
  useEffect(() => {
    let q;
    if (view === 'hr') {
      if (!user) return;
      q = query(
        collection(db, 'jobs'),
        where('createdBy', '==', user.uid),
        orderBy('createdAt', 'desc')
      );
    } else if (view === 'candidate') {
      q = query(
        collection(db, 'jobs'),
        orderBy('createdAt', 'desc')
      );
    } else {
      setJobs([]);
      return;
    }

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const jobList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Job));
      setJobs(jobList);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'jobs');
    });
    return () => unsubscribe();
  }, [user, view]);

  // Resumes Listener
  useEffect(() => {
    if (!user || !selectedJob) {
      setResumes([]);
      return;
    }

    let q;
    if (view === 'hr') {
      q = query(
        collection(db, 'resumes'),
        where('jobId', '==', selectedJob.id),
        orderBy('score', 'desc')
      );
    } else if (view === 'candidate') {
      q = query(
        collection(db, 'resumes'),
        where('jobId', '==', selectedJob.id),
        where('createdBy', '==', user.uid)
      );
    } else {
      setResumes([]);
      return;
    }

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const resumeList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Resume));
      setResumes(resumeList);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'resumes');
    });
    return () => unsubscribe();
  }, [user, selectedJob, view]);

  // Resume Cleanup Effect
  useEffect(() => {
    if (view !== 'hr' || !user) return;

    const cleanupOldResumes = async () => {
      try {
        const threeMonthsAgo = new Date();
        threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
        const threeMonthsAgoTimestamp = Timestamp.fromDate(threeMonthsAgo);

        const q = query(
          collection(db, 'resumes'),
          where('createdAt', '<', threeMonthsAgoTimestamp)
        );

        const snapshot = await getDocs(q);
        if (snapshot.empty) return;

        let cleanedCount = 0;
        for (const resumeDoc of snapshot.docs) {
          try {
            await deleteDoc(resumeDoc.ref);
            cleanedCount++;
          } catch (error) {
            // Skip if no permission
          }
        }

        if (cleanedCount > 0) {
          toast.info(`Cleaned up ${cleanedCount} old resumes.`);
        }
      } catch (error) {
        console.error('Error cleaning up old resumes:', error);
      }
    };

    cleanupOldResumes();
  }, [view, user]);

  const handleAddJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    try {
      const docRef = await addDoc(collection(db, 'jobs'), {
        ...newJob,
        createdAt: Timestamp.now(),
        createdBy: user.uid
      });
      setNewJob({ 
        title: '', 
        description: '', 
        type: 'Full-Time',
        stipend: '',
        duration: '',
        location: '',
        eligibility: '',
        skillsRequired: []
      });
      setIsAddingJob(false);
      toast.success('Job description added successfully');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'jobs');
      toast.error('Failed to add job');
    }
  };

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (!selectedJob) {
      toast.error('Please select a job description first');
      return;
    }

    setIsUploading(true);
    const uploadToast = toast.loading(`Processing ${acceptedFiles.length} resumes...`);

    try {
      for (const file of acceptedFiles) {
        const text = await extractText(file);
        const analysis = await analyzeResume(text, selectedJob.description);
        
        await addDoc(collection(db, 'resumes'), {
          ...analysis,
          fileName: file.name,
          jobId: selectedJob.id,
          createdAt: Timestamp.now(),
          createdBy: user?.uid || 'anonymous'
        });
      }
      toast.success('All resumes processed successfully', { id: uploadToast });
    } catch (error: any) {
      toast.error(error.message || 'Failed to process resumes', { id: uploadToast });
    } finally {
      setIsUploading(false);
    }
  }, [selectedJob, user]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
    onDrop,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx']
    },
    disabled: isUploading
  });

  const handleDeleteResume = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'resumes', id));
      toast.success('Resume deleted');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `resumes/${id}`);
      toast.error('Failed to delete resume');
    }
  };

  const handleGetAdvice = async () => {
    if (resumes.length === 0 || !selectedJob) return;
    setIsCoachLoading(true);
    try {
      const advice = await getCareerCoachAdvice(
        resumes[0].missingSkills || [],
        resumes[0].skills || [],
        selectedJob.title
      );
      setCareerAdvice(advice);
      setShowCoach(true);
    } catch (error) {
      toast.error('Failed to get career advice');
    } finally {
      setIsCoachLoading(false);
    }
  };

  const handleDeleteJob = async (e: React.MouseEvent, jobId: string) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this job and all its resumes?')) return;
    
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'jobs', jobId));
      
      const resumesQuery = query(collection(db, 'resumes'), where('jobId', '==', jobId));
      const resumesSnapshot = await getDocs(resumesQuery);
      resumesSnapshot.forEach((resumeDoc) => {
        batch.delete(resumeDoc.ref);
      });
      
      await batch.commit();
      
      if (selectedJob?.id === jobId) {
        setSelectedJob(null);
      }
      toast.success('Job and associated resumes deleted successfully');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `jobs/${jobId} (batch)`);
      toast.error('Failed to delete job');
    }
  };

  const handleCommonUpload = async (acceptedFiles: File[]) => {
    if (!commonUploadJobId) {
      toast.error('Please select a job role');
      return;
    }

    const targetJob = jobs.find(j => j.id === commonUploadJobId);
    if (!targetJob) return;

    setIsUploading(true);
    const uploadToast = toast.loading(`Processing ${acceptedFiles.length} resumes...`);

    try {
      for (const file of acceptedFiles) {
        const text = await extractText(file);
        const analysis = await analyzeResume(text, targetJob.description);
        
        await addDoc(collection(db, 'resumes'), {
          ...analysis,
          fileName: file.name,
          jobId: targetJob.id,
          createdAt: Timestamp.now(),
          createdBy: user?.uid || 'anonymous'
        });
      }
      toast.success('Resumes uploaded and analyzed successfully', { id: uploadToast });
      setIsCommonUploadOpen(false);
      setCommonUploadJobId('');
    } catch (error: any) {
      toast.error(error.message || 'Failed to process resumes', { id: uploadToast });
    } finally {
      setIsUploading(false);
    }
  };

  const { getRootProps: getCommonRootProps, getInputProps: getCommonInputProps, isDragActive: isCommonDragActive } = useDropzone({ 
    onDrop: handleCommonUpload,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx']
    },
    disabled: isUploading || !commonUploadJobId
  });

  const filteredResumes = resumes
    .filter(r => 
      r.candidateName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.skills.some(s => s.toLowerCase().includes(searchTerm.toLowerCase()))
    )
    .sort((a, b) => {
      if (sortBy === 'score') return b.score - a.score;
      return b.createdAt.toMillis() - a.createdAt.toMillis();
    });

  if (!isAuthReady) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
        <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (view === 'landing') {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center p-4">
        <Toaster position="top-right" richColors />
        <div className="max-w-4xl w-full flex flex-col items-center">
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center mb-12"
          >
            <div className="w-20 h-20 bg-blue-600 rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-xl shadow-blue-200">
              <FileText className="text-white w-10 h-10" />
            </div>
            <h1 className="text-5xl font-black text-neutral-900 mb-4 tracking-tight">RecruitAI</h1>
            <p className="text-neutral-500 text-xl">The future of intelligent recruitment</p>
          </motion.div>

          <div className="grid md:grid-cols-2 gap-8 w-full">
            <motion.div 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="bg-white rounded-3xl shadow-xl p-10 border border-neutral-200 flex flex-col items-center text-center group hover:border-blue-500 transition-all"
            >
              <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-blue-600 transition-colors">
                <UserIcon className="text-blue-600 w-8 h-8 group-hover:text-white transition-colors" />
              </div>
              <h2 className="text-2xl font-bold text-neutral-900 mb-4">HR Portal</h2>
              <p className="text-neutral-500 mb-8 flex-1">Post jobs, analyze resumes, and find the best talent with AI-powered ranking.</p>
              <button 
                onClick={() => {
                  setActivePortal('Jobs');
                  setView('hr');
                }}
                className="w-full bg-blue-600 text-white font-bold py-4 px-6 rounded-2xl hover:bg-blue-700 transition-all shadow-lg shadow-blue-100 active:scale-95"
              >
                {user ? 'Enter HR Portal' : 'Login as HR'}
              </button>
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 }}
              className="bg-white rounded-3xl shadow-xl p-10 border border-neutral-200 flex flex-col items-center text-center group hover:border-emerald-500 transition-all"
            >
              <div className="w-16 h-16 bg-emerald-50 rounded-2xl flex items-center justify-center mb-6 group-hover:bg-emerald-600 transition-colors">
                <FileText className="text-emerald-600 w-8 h-8 group-hover:text-white transition-colors" />
              </div>
              <h2 className="text-2xl font-bold text-neutral-900 mb-4">Candidate Portal</h2>
              <p className="text-neutral-500 mb-8 flex-1">Discover opportunities and apply to positions that match your skills perfectly.</p>
              <div className="flex flex-col w-full gap-3">
                <button 
                  onClick={() => {
                    setActivePortal('Jobs');
                    setView('candidate');
                  }}
                  className="w-full bg-emerald-600 text-white font-bold py-4 px-6 rounded-2xl hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 active:scale-95 flex items-center justify-center gap-2"
                >
                  <Search className="w-5 h-5" />
                  Find Jobs
                </button>
                <button 
                  onClick={() => {
                    setActivePortal('Internships');
                    setView('candidate');
                  }}
                  className="w-full bg-purple-600 text-white font-bold py-4 px-6 rounded-2xl hover:bg-purple-700 transition-all shadow-lg shadow-purple-100 active:scale-95 flex items-center justify-center gap-2"
                >
                  <Clock className="w-5 h-5" />
                  Find Internships
                </button>
              </div>
            </motion.div>
          </div>
          
          <p className="mt-12 text-neutral-400 text-sm">Powered by Gemini 3.1 Flash</p>
        </div>
      </div>
    );
  }

  if (view === 'hr' && !user) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center p-4">
        <Toaster position="top-right" richColors />
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-white rounded-3xl shadow-2xl p-10 text-center border border-neutral-200"
        >
          <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-8 shadow-lg shadow-blue-200">
            <UserIcon className="text-white w-8 h-8" />
          </div>
          <h1 className="text-3xl font-bold text-neutral-900 mb-2">HR Login</h1>
          <p className="text-neutral-500 mb-10">Sign in to manage your recruitment pipeline.</p>
          <button 
            onClick={handleLogin}
            disabled={isLoggingIn}
            className="w-full flex items-center justify-center gap-4 bg-white border-2 border-neutral-100 text-neutral-700 font-bold py-4 px-4 rounded-2xl hover:bg-neutral-50 hover:border-neutral-200 transition-all shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoggingIn ? (
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            ) : (
              <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/pjax/google.png" alt="Google" className="w-6 h-6" />
            )}
            {isLoggingIn ? 'Signing in...' : 'Continue with Google'}
          </button>
          <button 
            onClick={() => setView('landing')}
            className="mt-8 text-sm font-medium text-neutral-400 hover:text-neutral-600 transition-colors flex items-center justify-center gap-2 mx-auto"
          >
            <ChevronRight className="w-4 h-4 rotate-180" />
            Back to selection
          </button>
        </motion.div>
      </div>
    );
  }

  if (view === 'candidate' && !user) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center p-4">
        <Toaster position="top-right" richColors />
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-white rounded-3xl shadow-2xl p-10 text-center border border-neutral-200"
        >
          <div className="w-16 h-16 bg-emerald-600 rounded-2xl flex items-center justify-center mx-auto mb-8 shadow-lg shadow-emerald-200">
            <FileText className="text-white w-8 h-8" />
          </div>
          <h1 className="text-3xl font-bold text-neutral-900 mb-2">Candidate Login</h1>
          <p className="text-neutral-500 mb-10">Sign in to browse jobs and track your applications.</p>
          <button 
            onClick={handleLogin}
            disabled={isLoggingIn}
            className="w-full flex items-center justify-center gap-4 bg-white border-2 border-neutral-100 text-neutral-700 font-bold py-4 px-4 rounded-2xl hover:bg-neutral-50 hover:border-neutral-200 transition-all shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoggingIn ? (
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
            ) : (
              <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/pjax/google.png" alt="Google" className="w-6 h-6" />
            )}
            {isLoggingIn ? 'Signing in...' : 'Continue with Google'}
          </button>
          <button 
            onClick={() => setView('landing')}
            className="mt-8 text-sm font-medium text-neutral-400 hover:text-neutral-600 transition-colors flex items-center justify-center gap-2 mx-auto"
          >
            <ChevronRight className="w-4 h-4 rotate-180" />
            Back to selection
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-50 flex flex-col md:flex-row">
      <Toaster position="top-right" richColors />
      
      {/* Sidebar */}
      <aside className="w-full md:w-80 bg-white border-r border-neutral-200 flex flex-col h-screen sticky top-0">
        <div className="p-6 border-b border-neutral-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
              <FileText className="text-white w-5 h-5" />
            </div>
            <span className="font-bold text-neutral-900">RecruitAI</span>
          </div>
          <button onClick={handleLogout} className="text-neutral-400 hover:text-red-500 transition-colors">
            <LogOut className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {view === 'hr' ? (
            <>
              <button 
                onClick={() => {
                  setNewJob(prev => ({ ...prev, type: activePortal === 'Jobs' ? 'Full-Time' : 'Internship' }));
                  setIsAddingJob(true);
                }}
                className={cn(
                  "w-full flex items-center justify-center gap-2 font-bold py-3 px-4 rounded-xl transition-all shadow-lg active:scale-95",
                  activePortal === 'Jobs' 
                    ? "bg-blue-600 text-white hover:bg-blue-700 shadow-blue-100" 
                    : "bg-purple-600 text-white hover:bg-purple-700 shadow-purple-100"
                )}
              >
                <Plus className="w-5 h-5" />
                {activePortal === 'Jobs' ? 'New Job Description' : 'New Internship Description'}
              </button>
              <button 
                onClick={() => setIsCommonUploadOpen(true)}
                className={cn(
                  "w-full flex items-center justify-center gap-2 bg-white border-2 font-bold py-3 px-4 rounded-xl transition-all active:scale-95",
                  activePortal === 'Jobs' 
                    ? "border-blue-50 text-blue-600 hover:bg-blue-50" 
                    : "border-purple-50 text-purple-600 hover:bg-purple-50"
                )}
              >
                <Upload className="w-5 h-5" />
                Resume Upload
              </button>
            </>
          ) : (
            <button 
              onClick={() => setView('landing')}
              className="w-full flex items-center justify-center gap-2 bg-neutral-100 text-neutral-600 font-medium py-2 px-4 rounded-lg hover:bg-neutral-200 transition-all"
            >
              <ChevronRight className="w-4 h-4 rotate-180" />
              Back to Home
            </button>
          )}

          <div className="flex gap-2 p-1 bg-neutral-100 rounded-xl">
            {['Jobs', 'Internships'].map((portal) => (
              <button
                key={portal}
                onClick={() => setActivePortal(portal as any)}
                className={cn(
                  "flex-1 py-1.5 text-xs font-bold rounded-lg transition-all",
                  activePortal === portal 
                    ? portal === 'Jobs' 
                      ? "bg-white text-blue-600 shadow-sm" 
                      : "bg-white text-purple-600 shadow-sm"
                    : "text-neutral-500 hover:text-neutral-700"
                )}
              >
                {portal}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <input 
              type="text" 
              placeholder="Search roles..." 
              value={jobSearchTerm}
              onChange={(e) => setJobSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-neutral-50 border border-neutral-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 transition-all"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2 custom-scrollbar">
          {jobs
            .filter(job => {
              const matchesSearch = job.title.toLowerCase().includes(jobSearchTerm.toLowerCase());
              const jobType = job.type || 'Full-Time';
              const matchesPortal = activePortal === 'Jobs' 
                ? jobType === 'Full-Time' 
                : jobType === 'Internship';
              return matchesSearch && matchesPortal;
            })
            .map(job => (
            <div
              key={job.id}
              onClick={() => setSelectedJob(job)}
              className={cn(
                "w-full text-left p-4 rounded-2xl transition-all group relative cursor-pointer",
                selectedJob?.id === job.id 
                  ? "bg-blue-50 text-blue-700 ring-1 ring-blue-100" 
                  : "text-neutral-600 hover:bg-neutral-50"
              )}
            >
              <div className="font-bold truncate pr-6">{job.title}</div>
              <div className="flex flex-col gap-1 mt-1">
                <div className="flex items-center gap-2">
                  <span className={cn(
                    "text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider",
                    job.type === 'Internship' ? "bg-purple-100 text-purple-700" : "bg-blue-100 text-blue-700"
                  )}>
                    {job.type || 'Full-Time'}
                  </span>
                  {job.location && (
                    <span className="text-[10px] text-neutral-400 flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      {job.location}
                    </span>
                  )}
                </div>
                {job.type === 'Internship' && (job.stipend || job.duration) && (
                  <div className="text-[10px] text-neutral-500 flex items-center gap-2">
                    {job.stipend && <span>{job.stipend}</span>}
                    {job.stipend && job.duration && <span className="w-1 h-1 bg-neutral-300 rounded-full" />}
                    {job.duration && <span>{job.duration}</span>}
                  </div>
                )}
              </div>
              {view === 'hr' && (
                <button 
                  onClick={(e) => handleDeleteJob(e, job.id)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-neutral-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>

        {user && (
          <div className="p-4 border-t border-neutral-100 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-neutral-200 overflow-hidden ring-2 ring-neutral-50 shadow-sm">
              {user.photoURL ? (
                <img src={user.photoURL} alt={user.displayName || ''} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-neutral-300 text-white">
                  <UserIcon className="w-6 h-6" />
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-neutral-900 truncate">{user.displayName || 'User'}</div>
              <div className="text-[10px] text-neutral-400 truncate uppercase tracking-wider font-semibold">
                {view === 'hr' ? 'HR Administrator' : `${activePortal === 'Jobs' ? 'Job' : 'Internship'} Candidate`}
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden">
        {selectedJob ? (
          <>
            {/* Header */}
            <header className="bg-white border-b border-neutral-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-neutral-900">{selectedJob.title}</h2>
                <p className="text-neutral-500 text-sm line-clamp-1 max-w-2xl">{selectedJob.description}</p>
              </div>
              {view === 'hr' && (
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                    <input 
                      type="text" 
                      placeholder="Search candidates..." 
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-10 pr-4 py-2 bg-neutral-100 border-none rounded-lg text-sm focus:ring-2 focus:ring-blue-500 w-full md:w-64"
                    />
                  </div>
                  <div className="flex items-center bg-neutral-100 rounded-lg p-1">
                    <button 
                      onClick={() => setSortBy('score')}
                      className={cn("p-1.5 rounded-md transition-all", sortBy === 'score' ? "bg-white shadow-sm text-blue-600" : "text-neutral-500")}
                    >
                      <ArrowUpDown className="w-4 h-4" />
                    </button>
                    <button 
                      onClick={() => setSortBy('date')}
                      className={cn("p-1.5 rounded-md transition-all", sortBy === 'date' ? "bg-white shadow-sm text-blue-600" : "text-neutral-500")}
                    >
                      <Filter className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </header>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-6">
              {view === 'hr' ? (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left Column: Job Details */}
                  <div className="lg:col-span-1 space-y-6">
                    <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-sm">
                      <h3 className="font-bold text-neutral-900 mb-4 flex items-center gap-2">
                        <FileText className="w-4 h-4 text-blue-600" />
                        Job Details
                      </h3>
                      <div className="space-y-4">
                        <div>
                          <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Title</label>
                          <div className="flex items-center gap-2">
                            <div className="text-neutral-700 font-bold text-lg">{selectedJob.title}</div>
                            <span className={cn(
                              "text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider",
                              selectedJob.type === 'Internship' ? "bg-purple-50 text-purple-600" : "bg-blue-50 text-blue-600"
                            )}>
                              {selectedJob.type}
                            </span>
                          </div>
                        </div>

                        {selectedJob.location && (
                          <div className="flex items-center gap-2 text-neutral-600">
                            <MapPin className="w-4 h-4 text-neutral-400" />
                            <span className="text-sm font-medium">{selectedJob.location}</span>
                          </div>
                        )}

                        {selectedJob.type === 'Internship' && (
                          <>
                            <div className="grid grid-cols-2 gap-4 pt-2">
                              {selectedJob.stipend && (
                                <div className="bg-neutral-50 p-3 rounded-xl border border-neutral-100">
                                  <div className="flex items-center gap-2 text-neutral-400 mb-1">
                                    <DollarSign className="w-3 h-3" />
                                    <span className="text-[10px] font-bold uppercase tracking-wider">Stipend</span>
                                  </div>
                                  <div className="text-sm font-bold text-neutral-700">{selectedJob.stipend}</div>
                                </div>
                              )}
                              {selectedJob.duration && (
                                <div className="bg-neutral-50 p-3 rounded-xl border border-neutral-100">
                                  <div className="flex items-center gap-2 text-neutral-400 mb-1">
                                    <Clock className="w-3 h-3" />
                                    <span className="text-[10px] font-bold uppercase tracking-wider">Duration</span>
                                  </div>
                                  <div className="text-sm font-bold text-neutral-700">{selectedJob.duration}</div>
                                </div>
                              )}
                            </div>
                            {selectedJob.eligibility && (
                              <div>
                                <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Eligibility</label>
                                <div className="text-neutral-600 text-sm mt-1 flex items-center gap-2">
                                  <GraduationCap className="w-4 h-4 text-neutral-400" />
                                  {selectedJob.eligibility}
                                </div>
                              </div>
                            )}
                            {selectedJob.skillsRequired && selectedJob.skillsRequired.length > 0 && (
                              <div>
                                <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Required Skills</label>
                                <div className="flex flex-wrap gap-2 mt-2">
                                  {selectedJob.skillsRequired.map(skill => (
                                    <span key={skill} className="px-2 py-1 bg-purple-50 text-purple-600 rounded text-[10px] font-bold uppercase tracking-wider border border-purple-100">
                                      {skill}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        )}

                        <div>
                          <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Description</label>
                          <div className="text-neutral-600 text-sm whitespace-pre-wrap mt-1 max-h-[40vh] overflow-y-auto pr-2 custom-scrollbar">
                            {selectedJob.description}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Results List */}
                  <div className="lg:col-span-2 space-y-4">
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="font-bold text-neutral-900">Ranked Candidates ({filteredResumes.length})</h3>
                      <div className="flex items-center gap-4 text-sm">
                        <div className="flex items-center gap-1.5">
                          <div className="w-2 h-2 rounded-full bg-green-500" />
                          <span className="text-neutral-500">High Match ({'>'}80%)</span>
                        </div>
                      </div>
                    </div>

                    <AnimatePresence mode="popLayout">
                      {filteredResumes.length > 0 ? (
                        filteredResumes.map((resume, index) => (
                          <motion.div
                            key={resume.id}
                            layout
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            transition={{ delay: index * 0.05 }}
                            className="bg-white rounded-2xl border border-neutral-200 p-5 hover:shadow-md transition-all group"
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex-1">
                                <div className="flex items-center gap-3 mb-1">
                                  <h4 className="font-bold text-neutral-900 text-lg">{resume.candidateName}</h4>
                                  <span className={cn(
                                    "px-2 py-0.5 rounded-full text-xs font-bold",
                                    resume.score >= 80 ? "bg-green-100 text-green-700" :
                                    resume.score >= 60 ? "bg-yellow-100 text-yellow-700" :
                                    "bg-red-100 text-red-700"
                                  )}>
                                    {resume.score}% Match
                                  </span>
                                </div>
                                <div className="text-sm text-neutral-500 mb-3 flex items-center gap-3">
                                  <span>{resume.email}</span>
                                  <span className="w-1 h-1 bg-neutral-300 rounded-full" />
                                  <span>{resume.fileName}</span>
                                </div>
                                <div className="flex flex-wrap gap-2 mb-4">
                                  {resume.skills.slice(0, 5).map(skill => (
                                    <span key={skill} className="px-2 py-1 bg-neutral-100 text-neutral-600 rounded text-xs font-medium">
                                      {skill}
                                    </span>
                                  ))}
                                  {resume.skills.length > 5 && (
                                    <span className="px-2 py-1 text-neutral-400 text-xs font-medium">
                                      +{resume.skills.length - 5} more
                                    </span>
                                  )}
                                </div>
                                <div className="text-sm text-neutral-600 line-clamp-2 italic">
                                  "{resume.summary}"
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-4">
                                <div className={cn(
                                  "w-12 h-12 rounded-full border-4 flex items-center justify-center font-bold text-sm",
                                  resume.score >= 80 ? "border-green-500 text-green-600" :
                                  resume.score >= 60 ? "border-yellow-500 text-yellow-600" :
                                  "border-red-500 text-red-600"
                                )}>
                                  {resume.score}
                                </div>
                                <button 
                                  onClick={() => handleDeleteResume(resume.id)}
                                  className="p-2 text-neutral-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100"
                                >
                                  <Trash2 className="w-5 h-5" />
                                </button>
                              </div>
                            </div>
                          </motion.div>
                        ))
                      ) : (
                        <div className="bg-white rounded-2xl border border-neutral-200 border-dashed p-12 text-center">
                          <div className="w-12 h-12 bg-neutral-100 rounded-full flex items-center justify-center mx-auto mb-4">
                            <Search className="text-neutral-400 w-6 h-6" />
                          </div>
                          <h4 className="font-bold text-neutral-900">No candidates yet</h4>
                          <p className="text-neutral-500 text-sm mt-1">Upload resumes to start screening for this position.</p>
                        </div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              ) : (
                <div className="max-w-4xl mx-auto space-y-8">
                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-white rounded-3xl border border-neutral-200 p-8 shadow-sm"
                  >
                    <h3 className="text-xl font-bold text-neutral-900 mb-4">Job Description</h3>
                    <div className="prose prose-neutral max-w-none text-neutral-600 leading-relaxed whitespace-pre-wrap">
                      {selectedJob.description}
                    </div>
                  </motion.div>

                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.1 }}
                    className="bg-white rounded-3xl border border-neutral-200 p-8 shadow-sm text-center"
                  >
                    <div className="max-w-md mx-auto">
                      {resumes.length > 0 ? (
                        <div className="py-8">
                          <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6">
                            <CheckCircle2 className="w-10 h-10 text-emerald-600" />
                          </div>
                          <h3 className="text-3xl font-black text-neutral-900 mb-2">Applied Successfully!</h3>
                          <p className="text-neutral-500 mb-6 font-medium">
                            You have already submitted your application for this position. Our hiring team will review your profile and contact you if there's a match.
                          </p>
                          <div className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-50 text-emerald-700 rounded-full text-sm font-bold border border-emerald-100 mb-6">
                            <FileText className="w-4 h-4" />
                            {resumes[0].fileName}
                          </div>

                          <div className="mt-8 pt-8 border-t border-neutral-100">
                            <div className="flex flex-col items-center">
                              <div className="w-12 h-12 bg-blue-50 rounded-2xl flex items-center justify-center mb-4">
                                <Sparkles className="w-6 h-6 text-blue-600" />
                              </div>
                              <h4 className="text-xl font-bold text-neutral-900 mb-2">AI Career Coach</h4>
                              <p className="text-neutral-500 text-sm mb-6 max-w-xs mx-auto">
                                Based on your resume, we've identified some missing skills. Get a personalized learning path to improve your match score!
                              </p>
                              <button
                                onClick={handleGetAdvice}
                                disabled={isCoachLoading}
                                className="flex items-center gap-2 bg-blue-600 text-white font-bold py-3 px-6 rounded-xl hover:bg-blue-700 transition-all shadow-lg shadow-blue-100 disabled:opacity-50"
                              >
                                {isCoachLoading ? (
                                  <Loader2 className="w-5 h-5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-5 h-5" />
                                )}
                                Get Learning Path
                              </button>
                            </div>

                            {showCoach && careerAdvice.length > 0 && (
                              <motion.div 
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="mt-10 text-left space-y-6"
                              >
                                {careerAdvice.map((advice, idx) => (
                                  <div key={idx} className="bg-neutral-50 rounded-2xl p-6 border border-neutral-100">
                                    <h5 className="text-lg font-bold text-neutral-900 mb-4 flex items-center gap-2">
                                      <BookOpen className="w-5 h-5 text-blue-600" />
                                      Skill: {advice.skill}
                                    </h5>
                                    
                                    <div className="space-y-4">
                                      <div>
                                        <p className="text-xs font-bold text-neutral-400 uppercase tracking-wider mb-2">Learning Steps</p>
                                        <div className="space-y-2">
                                          {advice.learningSteps.map((step, sIdx) => (
                                            <div key={sIdx} className="flex gap-3 items-start">
                                              <div className="w-5 h-5 rounded-full bg-blue-100 text-blue-600 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                                                {sIdx + 1}
                                              </div>
                                              <p className="text-sm text-neutral-600">{step}</p>
                                            </div>
                                          ))}
                                        </div>
                                      </div>

                                      <div className="grid grid-cols-2 gap-4">
                                        <div>
                                          <p className="text-xs font-bold text-neutral-400 uppercase tracking-wider mb-2">Resources</p>
                                          <div className="space-y-1">
                                            {advice.resources.map((res, rIdx) => (
                                              <div key={rIdx} className="flex items-center gap-2 text-blue-600 text-xs hover:underline cursor-pointer">
                                                <Youtube className="w-3 h-3" />
                                                <span className="truncate">{res}</span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                        <div>
                                          <p className="text-xs font-bold text-neutral-400 uppercase tracking-wider mb-2">Est. Time</p>
                                          <div className="flex items-center gap-2 text-neutral-600 text-xs">
                                            <Clock className="w-3 h-3" />
                                            {advice.estimatedTime}
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </motion.div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="w-16 h-16 bg-emerald-100 rounded-2xl flex items-center justify-center mx-auto mb-6">
                            <Upload className="w-8 h-8 text-emerald-600" />
                          </div>
                          <h3 className="text-2xl font-bold text-neutral-900 mb-2">Apply for this Position</h3>
                          <p className="text-neutral-500 mb-8">Upload your resume (PDF or DOCX) to apply for this role. Our team will review your application and get back to you.</p>
                          
                          <div 
                            {...getRootProps()} 
                            className={cn(
                              "border-2 border-dashed rounded-2xl p-12 transition-all cursor-pointer flex flex-col items-center justify-center gap-4",
                              isDragActive ? "border-emerald-500 bg-emerald-50" : "border-neutral-200 hover:border-emerald-400 hover:bg-neutral-50",
                              isUploading && "opacity-50 cursor-not-allowed"
                            )}
                          >
                            <input {...getInputProps()} />
                            {isUploading ? (
                              <div className="flex flex-col items-center gap-4">
                                <Loader2 className="w-10 h-10 text-emerald-600 animate-spin" />
                                <p className="text-emerald-600 font-semibold">Processing your application...</p>
                              </div>
                            ) : (
                              <>
                                <p className="text-neutral-600 font-medium">Click to upload or drag and drop</p>
                                <p className="text-xs text-neutral-400">PDF or DOCX (Max 10MB)</p>
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </motion.div>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className={cn(
              "w-20 h-20 rounded-3xl flex items-center justify-center mb-6",
              activePortal === 'Jobs' ? "bg-blue-50" : "bg-purple-50"
            )}>
              {activePortal === 'Jobs' ? (
                <FileText className="text-blue-600 w-10 h-10" />
              ) : (
                <Clock className="text-purple-600 w-10 h-10" />
              )}
            </div>
            <h2 className="text-2xl font-bold text-neutral-900">
              {activePortal === 'Jobs' ? 'Select or Create a Job' : 'Select or Create an Internship'}
            </h2>
            <p className="text-neutral-500 max-w-md mt-2">
              {activePortal === 'Jobs' 
                ? "To start screening, select an existing job description from the sidebar or create a new one to match resumes against."
                : "To start screening, select an existing internship description from the sidebar or create a new one to match resumes against."
              }
            </p>
          </div>
        )}
      </main>

      {/* Modals */}
      <AnimatePresence>
        {isAddingJob && (
          <div className="fixed inset-0 bg-neutral-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
            >
              <div className="p-6 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50 flex-shrink-0">
                <div>
                  <h2 className="text-2xl font-bold text-neutral-900">
                    {activePortal === 'Jobs' ? 'New Job Description' : 'New Internship Description'}
                  </h2>
                  <p className="text-neutral-500 text-sm">
                    {activePortal === 'Jobs' ? 'Define the role you\'re hiring for' : 'Define the internship opportunity'}
                  </p>
                </div>
                <button 
                  onClick={() => setIsAddingJob(false)}
                  className="p-2 hover:bg-white rounded-xl transition-all text-neutral-400 hover:text-neutral-900 shadow-sm"
                >
                  <Plus className="w-6 h-6 rotate-45" />
                </button>
              </div>
              <form onSubmit={handleAddJob} className="p-6 space-y-6 overflow-y-auto flex-1 custom-scrollbar">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-bold text-neutral-700 mb-2">Job Title</label>
                    <input 
                      required
                      type="text" 
                      placeholder="e.g. Senior Frontend Engineer"
                      value={newJob.title}
                      onChange={e => setNewJob({ ...newJob, title: e.target.value })}
                      className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-neutral-700 mb-2">Location</label>
                    <input 
                      type="text" 
                      placeholder="e.g. Remote, New York, NY"
                      value={newJob.location}
                      onChange={e => setNewJob({ ...newJob, location: e.target.value })}
                      className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-neutral-700 mb-2">Role Type</label>
                  <div className="flex gap-4">
                    {['Full-Time', 'Internship'].map((type) => (
                      <label key={type} className="flex-1">
                        <input
                          type="radio"
                          name="jobType"
                          value={type}
                          checked={newJob.type === type}
                          onChange={(e) => setNewJob({ ...newJob, type: e.target.value as any })}
                          className="sr-only peer"
                        />
                        <div className="text-center py-3 px-4 rounded-xl border-2 border-neutral-100 text-neutral-600 font-bold cursor-pointer peer-checked:border-blue-600 peer-checked:text-blue-600 peer-checked:bg-blue-50 transition-all">
                          {type}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {newJob.type === 'Internship' && (
                  <motion.div 
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    className="space-y-6"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <label className="block text-sm font-bold text-neutral-700 mb-2">Stipend (Monthly)</label>
                        <input 
                          type="text" 
                          placeholder="e.g. $2,000 / month"
                          value={newJob.stipend}
                          onChange={e => setNewJob({ ...newJob, stipend: e.target.value })}
                          className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-neutral-700 mb-2">Duration</label>
                        <input 
                          type="text" 
                          placeholder="e.g. 6 Months"
                          value={newJob.duration}
                          onChange={e => setNewJob({ ...newJob, duration: e.target.value })}
                          className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-neutral-700 mb-2">Eligibility Criteria</label>
                      <input 
                        type="text" 
                        placeholder="e.g. Final year students, Recent graduates"
                        value={newJob.eligibility}
                        onChange={e => setNewJob({ ...newJob, eligibility: e.target.value })}
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-neutral-700 mb-2">Required Skills (comma separated)</label>
                      <input 
                        type="text" 
                        placeholder="e.g. React, Node.js, TypeScript"
                        value={newJob.skillsRequired?.join(', ')}
                        onChange={e => setNewJob({ ...newJob, skillsRequired: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                      />
                    </div>
                  </motion.div>
                )}
                <div>
                  <label className="block text-sm font-bold text-neutral-700 mb-2">Job Description</label>
                  <textarea 
                    required
                    rows={8}
                    placeholder="Paste the full job description here, including requirements, skills, and responsibilities..."
                    value={newJob.description}
                    onChange={e => setNewJob({ ...newJob, description: e.target.value })}
                    className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all resize-none"
                  />
                </div>
                <div className="flex gap-3 pt-2">
                  <button 
                    type="button"
                    onClick={() => setIsAddingJob(false)}
                    className="flex-1 py-3 px-4 rounded-xl font-bold text-neutral-600 hover:bg-neutral-100 transition-all"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    className="flex-1 py-3 px-4 rounded-xl font-bold bg-blue-600 text-white hover:bg-blue-700 transition-all shadow-lg shadow-blue-200 active:scale-95"
                  >
                    Create Job
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {isCommonUploadOpen && (
          <div className="fixed inset-0 bg-neutral-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
            >
              <div className="p-6 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50 flex-shrink-0">
                <div>
                  <h2 className="text-2xl font-bold text-neutral-900">
                    {activePortal === 'Jobs' ? 'Job Resume Upload' : 'Internship Resume Upload'}
                  </h2>
                  <p className="text-neutral-500 text-sm">
                    {activePortal === 'Jobs' ? 'Upload multiple resumes for a specific role' : 'Upload multiple resumes for an internship role'}
                  </p>
                </div>
                <button 
                  onClick={() => setIsCommonUploadOpen(false)}
                  className="p-2 hover:bg-white rounded-xl transition-all text-neutral-400 hover:text-neutral-900 shadow-sm"
                >
                  <Plus className="w-6 h-6 rotate-45" />
                </button>
              </div>
              <div className="p-6 space-y-6 overflow-y-auto flex-1 custom-scrollbar">
                <div>
                  <label className="block text-sm font-bold text-neutral-700 mb-2">Select Job Role</label>
                  <select 
                    value={commonUploadJobId}
                    onChange={(e) => setCommonUploadJobId(e.target.value)}
                    className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-blue-500 transition-all"
                  >
                    <option value="">Choose a job description...</option>
                    {jobs
                      .filter(job => {
                        const jobType = job.type || 'Full-Time';
                        return activePortal === 'Jobs' ? jobType === 'Full-Time' : jobType === 'Internship';
                      })
                      .map(job => (
                        <option key={job.id} value={job.id}>{job.title}</option>
                      ))}
                  </select>
                </div>

                <div 
                  {...getCommonRootProps()} 
                  className={cn(
                    "border-2 border-dashed rounded-2xl p-12 transition-all cursor-pointer flex flex-col items-center justify-center gap-4",
                    isCommonDragActive ? "border-blue-500 bg-blue-50" : "border-neutral-200 hover:border-blue-400 hover:bg-neutral-50",
                    (isUploading || !commonUploadJobId) && "opacity-50 cursor-not-allowed"
                  )}
                >
                  <input {...getCommonInputProps()} />
                  {isUploading ? (
                    <div className="flex flex-col items-center gap-4">
                      <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
                      <p className="text-blue-600 font-semibold">Processing resumes...</p>
                    </div>
                  ) : (
                    <>
                      <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center">
                        <Upload className="w-6 h-6 text-blue-600" />
                      </div>
                      <div className="text-center">
                        <p className="text-neutral-600 font-medium">Click to upload or drag and drop</p>
                        <p className="text-xs text-neutral-400 mt-1">PDF or DOCX (Max 10MB per file)</p>
                      </div>
                    </>
                  )}
                </div>

                {!commonUploadJobId && (
                  <div className="flex items-center gap-2 text-amber-600 bg-amber-50 p-3 rounded-lg text-sm font-medium">
                    <AlertCircle className="w-4 h-4" />
                    Please select a job role before uploading resumes.
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
