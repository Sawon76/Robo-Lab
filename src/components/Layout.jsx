import { Link, useLocation } from 'react-router-dom';

export default function Layout({ children }) {
  const location = useLocation();
  const isLearn = location.pathname.startsWith('/learn') || location.pathname === '/';
  const isKinematics = location.pathname.startsWith('/kinematics');
  const isPendant = location.pathname.startsWith('/pendant');
  const isCam = location.pathname.startsWith('/cam');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6 py-3.5">
          <Link
            to="/learn/articulated"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            RoboLab
          </Link>

          <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-4 sm:gap-5 text-sm font-medium">
            <Link
              to="/learn/articulated"
              className={`transition-colors whitespace-nowrap shrink-0 ${
                isLearn ? 'text-slate-900 underline underline-offset-4' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Learn Robots
            </Link>
            <Link
              to="/kinematics/articulated"
              className={`transition-colors whitespace-nowrap shrink-0 ${
                isKinematics ? 'text-slate-900 underline underline-offset-4' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kinematics Lab
            </Link>
            <Link
              to="/pendant/articulated"
              className={`transition-colors whitespace-nowrap shrink-0 ${
                isPendant ? 'text-slate-900 underline underline-offset-4' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Teach Pendant
            </Link>
            <Link
              to="/cam"
              className={`transition-colors whitespace-nowrap shrink-0 ${
                isCam ? 'text-slate-900 underline underline-offset-4' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              CAM Lab
            </Link>
          </nav>

          <Link
            to="/learn/scara"
            className="hidden sm:inline-flex rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Explore SCARA
          </Link>
        </div>
      </header>

      <main className="flex-1">{children}</main>
    </div>
  );
}
