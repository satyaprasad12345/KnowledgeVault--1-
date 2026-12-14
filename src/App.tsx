import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { AppProvider } from './store/AppContext';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoadingSkeleton } from './components/LoadingSkeleton';

const Upload = lazy(() => import('./pages/Upload'));
const DocumentLibrary = lazy(() => import('./pages/DocumentLibrary'));
const DocumentViewer = lazy(() => import('./pages/DocumentViewer'));
const KnowledgeBaseExplorer = lazy(() => import('./pages/KnowledgeBaseExplorer'));
const QAChat = lazy(() => import('./pages/QAChat'));
const InferenceVisualizer = lazy(() => import('./pages/InferenceVisualizer'));

function PageFallback() {
  return (
    <div className="mx-auto max-w-6xl p-6">
      <LoadingSkeleton rows={5} variant="stats" />
    </div>
  );
}

function BackToUploadOnBrowserBack() {
  const navigate = useNavigate();

  useEffect(() => {
    function handlePopState() {
      if (window.location.pathname !== '/upload') {
        navigate('/upload', { replace: true });
      }
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [navigate]);

  return null;
}

function AppRoutes() {
  const { pathname } = useLocation();
  const hasSidebar = pathname !== '/upload' && pathname !== '/qa';

  return (
    <>
      <Sidebar />
      <div className={hasSidebar ? 'lg:pl-64' : ''}>
        <ErrorBoundary>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<Navigate to="/upload" replace />} />
              <Route path="/upload" element={<Upload />} />
              <Route path="/documents" element={<DocumentLibrary />} />
              <Route path="/viewer" element={<DocumentViewer />} />
              <Route path="/viewer/:id" element={<DocumentViewer />} />
              <Route path="/kb" element={<KnowledgeBaseExplorer />} />
              <Route path="/qa" element={<QAChat />} />
              <Route path="/inference" element={<InferenceVisualizer />} />
              <Route path="/graph" element={<Navigate to="/kb" replace />} />
              <Route path="/analytics" element={<Navigate to="/kb" replace />} />
              <Route path="/history" element={<Navigate to="/documents" replace />} />
              <Route path="/settings" element={<Navigate to="/upload" replace />} />
              <Route path="/methodology" element={<Navigate to="/inference" replace />} />
              <Route path="/reasoning" element={<Navigate to="/inference" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </div>
      <ToastContainer />
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <BrowserRouter>
          <BackToUploadOnBrowserBack />
          <div className="min-h-screen bg-[#11152F] text-[#F0F2FF]">
            <AppRoutes />
          </div>
        </BrowserRouter>
      </AppProvider>
    </MotionConfig>
  );
}
