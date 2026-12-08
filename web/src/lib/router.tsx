import React, { createContext, useContext, useState, useEffect } from 'react';

interface RouterContextType {
  path: string;
  navigate: (to: string) => void;
}

const RouterContext = createContext<RouterContextType>({
  path: window.location.pathname,
  navigate: () => {},
});

export const BrowserRouter: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    const handlePopState = () => {
      setPath(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (to: string) => {
    if (to !== window.location.pathname) {
      window.history.pushState({}, '', to);
      setPath(to);
    }
  };

  return (
    <RouterContext.Provider value={{ path, navigate }}>
      {children}
    </RouterContext.Provider>
  );
};

export const useNavigate = () => {
  const { navigate } = useContext(RouterContext);
  return navigate;
};

const ParamsContext = createContext<Record<string, string>>({});
export const useParams = () => useContext(ParamsContext);

/** '/jobs/:key' matches '/jobs/abc' (the value is decoded); returns null when the path does not fit */
const matchPath = (pattern: string, path: string): Record<string, string> | null => {
  if (pattern === '*') return {};
  const a = pattern.replace(/\/+$/, '').split('/');
  const b = path.replace(/\/+$/, '').split('/');
  if (a.length !== b.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) { try { out[a[i].slice(1)] = decodeURIComponent(b[i]); } catch { out[a[i].slice(1)] = b[i]; } } else if (a[i] !== b[i]) return null;
  }
  return out;
};

export const Routes: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { path } = useContext(RouterContext);

  let match: React.ReactNode = null;
  let params: Record<string, string> = {};
  React.Children.forEach(children, (child) => {
    if (match) return;
    if (React.isValidElement(child)) {
      const childProps = child.props as { path?: string; element?: React.ReactNode };
      const m = matchPath(childProps.path || '', path);
      if (m) {
        match = childProps.element;
        params = m;
      }
    }
  });

  return <ParamsContext.Provider value={params}>{match}</ParamsContext.Provider>;
};

export const Route: React.FC<{ path: string; element: React.ReactNode }> = () => {
  return null;
};

export const Navigate: React.FC<{ to: string; replace?: boolean }> = ({ to }) => {
  const { navigate } = useContext(RouterContext);
  useEffect(() => {
    navigate(to);
  }, [navigate, to]);
  return null;
};
