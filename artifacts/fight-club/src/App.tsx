import { lazy, Suspense, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import Home from '@/pages/home';
import HowItWorks from '@/pages/how-it-works';
import Fighters from '@/pages/fighters';
import {
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const queryClient = new QueryClient();

// Dev-only rig prototype. A production build sees `DEV` as false and drops the import altogether.
const RigLab = import.meta.env.DEV ? lazy(() => import('@/components/arena/rig/lab')) : null;

function Router() {
  return (
    // Keep a shared shell (sidebar, navbar) outside the boundary so it
    // survives a page crash.
    <RoutedErrorBoundary>
      <Switch>
        {/* One page serves the picker and the daily routes, so moving between "/" and "/daily/<n>" keeps its state. */}
        <Route path="/" component={Home} />
        <Route path="/daily" component={Home} />
        <Route path="/daily/:n" component={Home} />
        <Route path="/how-it-works" component={HowItWorks} />
        <Route path="/fighters" component={Fighters} />
        {RigLab && <Route path="/lab"><Suspense fallback={null}><RigLab /></Suspense></Route>}
        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
