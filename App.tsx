
import React, { useState, useCallback } from 'react';
import { createHashRouter, RouterProvider, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { DataProvider } from './contexts/DataContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { SidebarProvider, useSidebar } from './contexts/SidebarContext';
import { ToastProvider } from './contexts/ToastContext';
import { DialogProvider } from './contexts/DialogContext';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import ComplexList from './pages/ComplexList';
import MissingDetails from './pages/MissingDetails';
import DisclosureGenerator from './pages/DisclosureGenerator';
import Reports from './pages/Reports';
import AdminPanel from './pages/AdminPanel';
import MeetingDocsTest from './pages/MeetingDocsTest';
import Financials from './pages/Financials';
import Financial from './pages/Financial';
import ContractorList from './pages/ContractorList';
import ResponseLibrary from './pages/ResponseLibrary';
import MeetingCalendar from './pages/MeetingCalendar';
import UserGuide from './pages/UserGuide';
import NewBusiness from './pages/NewBusiness';
import Sidebar from './components/Sidebar';
import GlobalSearch from './components/GlobalSearch';
import ErrorBoundary from './components/ErrorBoundary';
import { Menu } from 'lucide-react';

const ProtectedLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const { collapsed, toggleMobile } = useSidebar();
  const [searchOpen, setSearchOpen] = useState(false);
  const location = useLocation();
  const handleSearchOpen = useCallback(() => setSearchOpen(true), []);
  const handleSearchClose = useCallback(() => setSearchOpen(false), []);
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

  const mainMargin = collapsed ? 'lg:ml-[68px]' : 'lg:ml-64';

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950 transition-colors duration-300">
      <Sidebar onSearchOpen={handleSearchOpen} />
      <GlobalSearch open={searchOpen} onClose={handleSearchClose} onOpen={handleSearchOpen} />
      {/* Mobile hamburger */}
      <button
        onClick={toggleMobile}
        className="lg:hidden fixed top-4 left-4 z-50 p-2 bg-pink-700 dark:bg-slate-800 text-white rounded-lg shadow-lg"
        aria-label="Open menu"
      >
        <Menu size={20} />
      </button>
      <main className={`flex-1 min-w-0 ${mainMargin} transition-all duration-300 p-4 sm:p-8 pt-16 sm:pt-16 lg:pt-8`}>
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
      </main>
    </div>
  );
};

const AppRoutes = () => {
  const { isAuthenticated, isAuthReady, signedOut } = useAuth();
  const location = useLocation();
  // Wait for the saved sign-in, otherwise F5 would pass through the login page and lose the address.
  if (!isAuthReady) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 text-sm" role="status">Loading the portal…</div>
  );
  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to={(!signedOut && location.state?.from) || '/'} replace /> : <Login />} />
      <Route path="/"            element={<ProtectedLayout><Dashboard /></ProtectedLayout>} />
      <Route path="/complexes"   element={<ProtectedLayout><ComplexList /></ProtectedLayout>} />
      <Route path="/missing-details" element={<ProtectedLayout><MissingDetails /></ProtectedLayout>} />
      <Route path="/calendar"    element={<ProtectedLayout><MeetingCalendar /></ProtectedLayout>} />
      <Route path="/reports"     element={<ProtectedLayout><Reports /></ProtectedLayout>} />
      <Route path="/disclosure"  element={<ProtectedLayout><DisclosureGenerator /></ProtectedLayout>} />
      <Route path="/contractors" element={<ProtectedLayout><ContractorList /></ProtectedLayout>} />
      <Route path="/response-library" element={<ProtectedLayout><ResponseLibrary /></ProtectedLayout>} />
      <Route path="/admin"       element={<ProtectedLayout><AdminPanel /></ProtectedLayout>} />
      <Route path="/document-preparation" element={<ProtectedLayout><MeetingDocsTest /></ProtectedLayout>} />
      <Route path="/meeting-docs-test" element={<ProtectedLayout><MeetingDocsTest /></ProtectedLayout>} />
      <Route path="/financials"  element={<ProtectedLayout><Financials /></ProtectedLayout>} />
      <Route path="/financial"   element={<ProtectedLayout><Financial /></ProtectedLayout>} />
      <Route path="/help"         element={<ProtectedLayout><UserGuide /></ProtectedLayout>} />
      <Route path="/new-business" element={<ProtectedLayout><NewBusiness /></ProtectedLayout>} />
    </Routes>
  );
};

// Created once: a new router on each render would lose the page.
const router = createHashRouter([{ path: '*', element: <AppRoutes /> }]);

const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ToastProvider>
          <DialogProvider>
            <DataProvider>
              <SidebarProvider>
                <RouterProvider router={router} />
              </SidebarProvider>
            </DataProvider>
          </DialogProvider>
        </ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
