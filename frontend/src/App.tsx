import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { AppLayout, RequireAuth } from './components/Layout';
import Landing from './pages/public/Landing';
import { LoginPage, SignupPage } from './pages/public/AuthPages';
import CustomerDashboard from './pages/customer/CustomerDashboard';
import CustomerApplications from './pages/customer/ApplicationsList';
import ApplicationWizard from './pages/customer/ApplicationWizard';
import ApplicationDetailPage from './pages/customer/ApplicationDetailPage';
import CheckoutPage from './pages/customer/CheckoutPage';
import { ReviewerDashboard, ReviewerQueue } from './pages/reviewer/ReviewerPages';
import CaseDetail from './pages/reviewer/CaseDetail';
import ReportPage from './pages/shared/ReportPage';
import { OwnerApplications, OwnerDashboard, PaymentsPage, ReviewersPage } from './pages/owner/OwnerPages';
import { PathwayConfigPage, PathwaysPage } from './pages/owner/PathwayPages';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />

          <Route element={<RequireAuth />}>
            <Route element={<AppLayout />}>
              <Route path="/reports/:id" element={<ReportPage />} />

              <Route element={<RequireAuth roles={['CUSTOMER']} />}>
                <Route path="/customer" element={<CustomerDashboard />} />
                <Route path="/customer/applications" element={<CustomerApplications />} />
                <Route path="/customer/applications/new" element={<ApplicationWizard />} />
                <Route path="/customer/applications/:id" element={<ApplicationDetailPage />} />
                <Route path="/customer/applications/:id/edit" element={<ApplicationWizard />} />
                <Route path="/checkout/:reference" element={<CheckoutPage />} />
              </Route>

              <Route element={<RequireAuth roles={['REVIEWER']} />}>
                <Route path="/reviewer" element={<ReviewerDashboard />} />
                <Route path="/reviewer/queue" element={<ReviewerQueue />} />
                <Route path="/reviewer/cases/:id" element={<CaseDetail />} />
              </Route>

              <Route element={<RequireAuth roles={['BUSINESS_OWNER']} />}>
                <Route path="/owner" element={<OwnerDashboard />} />
                <Route path="/owner/applications" element={<OwnerApplications />} />
                <Route path="/owner/applications/:id" element={<CaseDetail />} />
                <Route path="/owner/reviewers" element={<ReviewersPage />} />
                <Route path="/owner/payments" element={<PaymentsPage />} />
                <Route path="/owner/pathways" element={<PathwaysPage />} />
                <Route path="/owner/pathways/:id" element={<PathwayConfigPage />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
