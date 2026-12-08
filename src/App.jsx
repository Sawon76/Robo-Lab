import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';

const LearnPage = lazy(() => import('./pages/LearnPage.jsx'));
const KinematicsLabPage = lazy(() => import('./pages/KinematicsLabPage.jsx'));
const TeachPendantPage = lazy(() => import('./pages/TeachPendantPage.jsx'));
const CamLabPage = lazy(() => import('./pages/CamLabPage.jsx'));

export default function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Suspense
          fallback={
            <div className="mx-auto max-w-7xl px-6 py-12 text-sm text-slate-500">
              Loading 3D robotics studio...
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<Navigate to="/learn/articulated" replace />} />
            <Route path="/learn" element={<Navigate to="/learn/articulated" replace />} />
            <Route path="/learn/:robotId" element={<LearnPage />} />
            <Route path="/kinematics" element={<Navigate to="/kinematics/articulated" replace />} />
            <Route path="/kinematics/:robotId" element={<KinematicsLabPage />} />
            <Route path="/pendant" element={<Navigate to="/pendant/articulated" replace />} />
            <Route path="/pendant/:robotId" element={<TeachPendantPage />} />
            <Route path="/cam" element={<CamLabPage />} />
            <Route path="*" element={<Navigate to="/learn/articulated" replace />} />
          </Routes>
        </Suspense>
      </Layout>
    </BrowserRouter>
  );
}
