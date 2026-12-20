import { useEffect, useState } from 'react';
import { fetchAuthSession } from 'aws-amplify/auth';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import CoordinatorView from './pages/CoordinatorView';
import ShelterView from './pages/ShelterView';
import VolunteerView from './pages/VolunteerView';
import RolePicker from './pages/RolePicker';

export default function RoleRouter({ user }) {
  const [role, setRole] = useState(null);
  const [storageKey, setStorageKey] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const session = await fetchAuthSession();
        const sub = session.tokens?.idToken?.payload?.sub || user?.userId;
        const key = `manualRole_${sub}`;
        setStorageKey(key);

        const groups = session.tokens?.idToken?.payload['cognito:groups'];
        if (groups?.length) {
          setRole(groups[0].toLowerCase());
        } else {
          setRole(localStorage.getItem(key));
        }
      } catch (err) {
        console.error("Auth session error:", err);
      } finally {
        setLoading(false);
      }
    })();
  }, [user]);

  const handlePick = (newRole) => {
    if (storageKey) localStorage.setItem(storageKey, newRole);
    setRole(newRole);
  };

  if (loading) return <div className="page">Loading...</div>;

  // Adapt user object to the shape expected by views
  const session = {
    role,
    name: user?.username || 'User',
    id: user?.userId || user?.username || 'anonymous'
  };

  return (
    <BrowserRouter>
      {!role ? (
        <RolePicker onPick={handlePick} />
      ) : (
        <Routes>
          <Route
            path="/coordinator"
            element={role === 'coordinator' ? <CoordinatorView session={session} /> : <Navigate to={`/${role}`} replace />}
          />
          <Route
            path="/shelter"
            element={role === 'shelter' ? <ShelterView session={session} /> : <Navigate to={`/${role}`} replace />}
          />
          <Route
            path="/volunteer"
            element={role === 'volunteer' ? <VolunteerView session={session} /> : <Navigate to={`/${role}`} replace />}
          />
          <Route path="*" element={<Navigate to={`/${role}`} replace />} />
        </Routes>
      )}
    </BrowserRouter>
  );
}
