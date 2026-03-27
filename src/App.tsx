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
import { analyzeResume, ResumeAnalysis } from './lib/ai';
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
  ArrowUpDown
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

interface Job {
  id: string;
  title: string;
  description: string;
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
  const [view, setView] = useState<'landing' | 'hr' | 'candidate'>('landing');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [isAddingJob, setIsAddingJob] = useState(false);
  const [isCommonUploadOpen, setIsCommonUploadOpen] = useState(false);
  const [commonUploadJobId, setCommonUploadJobId] = useState<string>('');
  const [newJob, setNewJob] = useState({ title: '', description: '' });
  const [isUploading, setIsUploading] = useState(false);
  const [jobSearchTerm, setJobSearchTerm] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'score' | 'date'>('score');

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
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
      if (jobList.length > 0 && !selectedJob) {
        setSelectedJob(jobList[0]);
      }
    });
    return () => unsubscribe();
  }, [user, view, selectedJob]);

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
    });
    return () => unsubscribe();
  }, [user, selectedJob, view]);

  // Cleanup old resumes (older than 3 months)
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

        const batch = writeBatch(db);
        snapshot.docs.forEach((doc) => {
          batch.delete(doc.ref);
        });

        await batch.commit();
        if (snapshot.size > 0) {
          toast.info(`Cleaned up ${snapshot.size} resumes older than 3 months.`);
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
      setNewJob({ title: '', description: '' });
      setIsAddingJob(false);
      toast.success('Job description added successfully');
    } catch (error) {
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
      toast.error('Failed to delete resume');
    }
  };

  const handleDeleteJob = async (e: React.MouseEvent, jobId: string) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this job and all its resumes?')) return;
    
    try {
      const batch = writeBatch(db);
      
      // Delete the job
      batch.delete(doc(db, 'jobs', jobId));
      
      // Find and delete associated resumes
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
      console.error("Delete error:", error);
      toast.error('Failed to delete job');
    }
  };

  const filteredResumes = resumes
    .filter(r => 
      r.candidateName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.skills.some(s => s.toLowerCase().includes(searchTerm.toLowerCase()))
    )
    .sort((a, b) => {
      if (sortBy === 'score') return b.score - a.score;
      return b.createdAt.toMillis() - a.createdAt.toMillis();
    });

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
                onClick={() => setView('hr')}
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
              <button 
                onClick={() => setView('candidate')}
                className="w-full bg-emerald-600 text-white font-bold py-4 px-6 rounded-2xl hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 active:scale-95"
              >
                {user ? 'Enter Candidate Portal' : 'Login as Candidate'}
              </button>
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
            onClick={signInWithGoogle}
            className="w-full flex items-center justify-center gap-4 bg-white border-2 border-neutral-100 text-neutral-700 font-bold py-4 px-4 rounded-2xl hover:bg-neutral-50 hover:border-neutral-200 transition-all shadow-sm active:scale-95"
          >
            <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/pjax/google.png" alt="Google" className="w-6 h-6" />
            Continue with Google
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
            onClick={signInWithGoogle}
            className="w-full flex items-center justify-center gap-4 bg-white border-2 border-neutral-100 text-neutral-700 font-bold py-4 px-4 rounded-2xl hover:bg-neutral-50 hover:border-neutral-200 transition-all shadow-sm active:scale-95"
          >
            <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/pjax/google.png" alt="Google" className="w-6 h-6" />
            Continue with Google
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
      
      {/* Sidebar - Jobs List */}
      <aside className="w-full md:w-80 bg-white border-r border-neutral-200 flex flex-col h-screen sticky top-0">
        <div className="p-6 border-bottom border-neutral-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
              <FileText className="text-white w-5 h-5" />
            </div>
            <span className="font-bold text-neutral-900">Screener</span>
          </div>
          <button onClick={() => { logOut(); setView('landing'); }} className="text-neutral-400 hover:text-red-500 transition-colors">
            <LogOut className="w-5 h-5" />
          </button>
        </div>

        {view === 'hr' && (
          <div className="p-4 space-y-2">
            <button 
              onClick={() => setIsAddingJob(true)}
              className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white font-medium py-2 px-4 rounded-lg hover:bg-blue-700 transition-all shadow-sm"
            >
              <Plus className="w-4 h-4" />
              New Job Description
            </button>
            <button 
              onClick={() => {
                if (selectedJob) setCommonUploadJobId(selectedJob.id);
                setIsCommonUploadOpen(true);
              }}
              className="w-full flex items-center justify-center gap-2 bg-white border border-blue-200 text-blue-600 font-medium py-2 px-4 rounded-lg hover:bg-blue-50 transition-all shadow-sm"
            >
              <Upload className="w-4 h-4" />
              Resume Upload
            </button>
          </div>
        )}

        {view === 'candidate' && (
          <div className="p-4 space-y-4">
            <button 
              onClick={() => setView('landing')}
              className="w-full flex items-center justify-center gap-2 bg-neutral-100 text-neutral-600 font-medium py-2 px-4 rounded-lg hover:bg-neutral-200 transition-all"
            >
              <ChevronRight className="w-4 h-4 rotate-180" />
              Back to Home
            </button>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
              <input 
                type="text" 
                placeholder="Search roles..." 
                value={jobSearchTerm}
                onChange={(e) => setJobSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-neutral-50 border border-neutral-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 transition-all"
              />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {jobs
            .filter(job => job.title.toLowerCase().includes(jobSearchTerm.toLowerCase()))
            .map(job => (
            <div key={job.id} className="group relative">
              <button
                onClick={() => setSelectedJob(job)}
                className={cn(
                  "w-full text-left p-3 rounded-xl transition-all pr-10",
                  selectedJob?.id === job.id 
                    ? "bg-blue-50 text-blue-700" 
                    : "text-neutral-600 hover:bg-neutral-100"
                )}
              >
                <div className="font-semibold truncate">{job.title}</div>
                <div className="text-xs opacity-60 truncate">
                  {new Date(job.createdAt.toMillis()).toLocaleDateString()}
                </div>
                {selectedJob?.id === job.id && (
                  <div className={cn(
                    "absolute top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full",
                    view === 'hr' ? "right-10 bg-blue-600" : "right-4 bg-emerald-600"
                  )} />
                )}
              </button>
              {view === 'hr' && (
                <button
                  onClick={(e) => handleDeleteJob(e, job.id)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-neutral-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100"
                  title="Delete Job"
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
                {view === 'hr' ? 'HR Administrator' : 'Candidate'}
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
                    {/* Job Details Section */}
                    <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-sm">
                      <h3 className="font-bold text-neutral-900 mb-4 flex items-center gap-2">
                        <FileText className="w-4 h-4 text-blue-600" />
                        Job Details
                      </h3>
                      <div className="space-y-4">
                        <div>
                          <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Title</label>
                          <div className="text-neutral-700 font-bold text-lg">{selectedJob.title}</div>
                        </div>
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
                          <div className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-50 text-emerald-700 rounded-full text-sm font-bold border border-emerald-100">
                            <FileText className="w-4 h-4" />
                            {resumes[0].fileName}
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
            <div className="w-20 h-20 bg-blue-50 rounded-3xl flex items-center justify-center mb-6">
              <Plus className="text-blue-600 w-10 h-10" />
            </div>
            <h2 className="text-2xl font-bold text-neutral-900">Select or Create a Job</h2>
            <p className="text-neutral-500 max-w-md mt-2">
              To start screening, select an existing job description from the sidebar or create a new one to match resumes against.
            </p>
          </div>
        )}
      </main>

      {/* Add Job Modal */}
      <AnimatePresence>
        {isAddingJob && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full p-8"
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-2xl font-bold text-neutral-900">New Job Description</h3>
                <button onClick={() => setIsAddingJob(false)} className="text-neutral-400 hover:text-neutral-600">
                  <Plus className="w-6 h-6 rotate-45" />
                </button>
              </div>
              <form onSubmit={handleAddJob} className="space-y-6">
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
      </AnimatePresence>

      {/* Common Upload Modal */}
      <AnimatePresence>
        {isCommonUploadOpen && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full p-8"
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-2xl font-bold text-neutral-900">Resume Upload</h3>
                <button onClick={() => setIsCommonUploadOpen(false)} className="text-neutral-400 hover:text-neutral-600">
                  <Plus className="w-6 h-6 rotate-45" />
                </button>
              </div>
              
              <div className="space-y-6">
                <div>
                  <label className="block text-sm font-bold text-neutral-700 mb-2">Select Target Job</label>
                  <select 
                    value={commonUploadJobId}
                    onChange={(e) => setCommonUploadJobId(e.target.value)}
                    className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  >
                    <option value="">-- Select a Job --</option>
                    {jobs.map(job => (
                      <option key={job.id} value={job.id}>{job.title}</option>
                    ))}
                  </select>
                </div>

                <div 
                  {...useDropzone({
                    onDrop: async (files) => {
                      const targetJob = jobs.find(j => j.id === commonUploadJobId);
                      if (!targetJob) {
                        toast.error('Please select a job first');
                        return;
                      }
                      
                      setIsUploading(true);
                      const uploadToast = toast.loading(`Processing ${files.length} resumes...`);
                      try {
                        for (const file of files) {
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
                        toast.success('All resumes processed successfully', { id: uploadToast });
                        setIsCommonUploadOpen(false);
                      } catch (error: any) {
                        toast.error(error.message || 'Failed to process resumes', { id: uploadToast });
                      } finally {
                        setIsUploading(false);
                      }
                    },
                    accept: {
                      'application/pdf': ['.pdf'],
                      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx']
                    },
                    disabled: isUploading || !commonUploadJobId
                  }).getRootProps()}
                  className={cn(
                    "border-2 border-dashed rounded-2xl p-12 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-4",
                    !commonUploadJobId ? "opacity-40 cursor-not-allowed bg-neutral-50 border-neutral-200" : "border-blue-200 hover:border-blue-400 hover:bg-blue-50",
                    isUploading && "opacity-50 cursor-not-allowed"
                  )}
                >
                  <input {...useDropzone({ onDrop: () => {} }).getInputProps()} />
                  <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center">
                    {isUploading ? (
                      <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
                    ) : (
                      <Upload className="w-8 h-8 text-blue-600" />
                    )}
                  </div>
                  <div>
                    <h4 className="font-bold text-neutral-900">
                      {commonUploadJobId ? 'Ready to Upload' : 'Select a Job First'}
                    </h4>
                    <p className="text-sm text-neutral-500 mt-1">
                      {commonUploadJobId ? 'Drag and drop resumes here' : 'You must choose which role these resumes are for'}
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
