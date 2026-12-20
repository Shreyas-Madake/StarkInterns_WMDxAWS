import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { Amplify } from "aws-amplify";
import { fetchAuthSession } from "aws-amplify/auth";
import { withAuthenticator } from "@aws-amplify/ui-react";
import "@aws-amplify/ui-react/styles.css";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";

import CoordinatorView from "./pages/CoordinatorView";
import ShelterView from "./pages/ShelterView";
import VolunteerView from "./pages/VolunteerView";

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || "ap-south-1_LZr3c10LP",
      userPoolClientId: import.meta.env.VITE_COGNITO_CLIENT_ID || "1d2tve1mpv79nplcgfveqtrrhj",
    },
  },
});

function RolePicker({ onPick }) {
  const navigate = useNavigate();
  const pick = (role) => {
    onPick(role);
    navigate(`/${role}`);
  };
  return (
    <div style={{ padding: "2rem", fontFamily: "system-ui, sans-serif", maxWidth: "400px", margin: "40px auto", border: "1px solid #e5e7eb", borderRadius: "10px", background: "#fff" }}>
      <h2 style={{ marginBottom: "1rem" }}>Select your role</h2>
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <button onClick={() => pick("coordinator")} style={{ padding: "10px", background: "#4f46e5", color: "#fff", border: "none", borderRadius: "6px", cursor: "pointer" }}>Coordinator</button>
        <button onClick={() => pick("shelter")} style={{ padding: "10px", background: "#4f46e5", color: "#fff", border: "none", borderRadius: "6px", cursor: "pointer" }}>Shelter</button>
        <button onClick={() => pick("volunteer")} style={{ padding: "10px", background: "#4f46e5", color: "#fff", border: "none", borderRadius: "6px", cursor: "pointer" }}>Volunteer</button>
      </div>
    </div>
  );
}

function RoleRouter({ user, signOut }) {
  const [role, setRole] = useState(null);
  const [storageKey, setStorageKey] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const session = await fetchAuthSession();
        const idToken = session.tokens?.idToken;
        const sub = idToken?.payload?.sub || user?.username || "default-user";
        const key = `manualRole_${sub}`;
        setStorageKey(key);

        const groups = idToken?.payload?.["cognito:groups"];
        if (groups?.length) {
          setRole(groups[0].toLowerCase());
        } else {
          setRole(localStorage.getItem(key));
        }

        // Store token for API client
        if (idToken) {
          localStorage.setItem("blanketrun_id_token", idToken.toString());
        }
      } catch (e) {
        console.error("Auth session error:", e);
      } finally {
        setLoading(false);
      }
    })();
  }, [user]);

  const handlePick = (newRole) => {
    if (storageKey) localStorage.setItem(storageKey, newRole);
    setRole(newRole);
  };

  if (loading) return <p style={{ padding: "2rem", textAlign: "center" }}>Loading session...</p>;

  // Construct session object for views
  const sessionObj = {
    id: user?.username || "user-sub",
    name: user?.username || "Volunteer/Staff",
    role: role,
  };

  return (
    <BrowserRouter>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem 2rem", background: "#f9fafb", borderBottom: "1px solid #e5e7eb" }}>
        <span style={{ fontWeight: 600, fontSize: "1.1rem" }}>Blanket Run</span>
        <div style={{ display: "flex", gap: "1rem", alignItems: "center" }}>
          {role && (
            <button onClick={() => { setRole(null); if (storageKey) localStorage.removeItem(storageKey); }} style={{ padding: "6px 12px", background: "#fff", border: "1px solid #d1d5db", borderRadius: "6px", cursor: "pointer" }}>Switch role</button>
          )}
          <button onClick={signOut} style={{ padding: "6px 12px", background: "#ef4444", color: "#fff", border: "none", borderRadius: "6px", cursor: "pointer" }}>Sign out</button>
        </div>
      </div>

      {!role ? (
        <RolePicker onPick={handlePick} />
      ) : (
        <Routes>
          <Route
            path="/coordinator"
            element={role === "coordinator" ? <CoordinatorView session={sessionObj} /> : <Navigate to={`/${role}`} replace />}
          />
          <Route
            path="/shelter"
            element={role === "shelter" ? <ShelterView session={sessionObj} /> : <Navigate to={`/${role}`} replace />}
          />
          <Route
            path="/volunteer"
            element={role === "volunteer" ? <VolunteerView session={sessionObj} /> : <Navigate to={`/${role}`} replace />}
          />
          <Route path="*" element={<Navigate to={`/${role}`} replace />} />
        </Routes>
      )}
    </BrowserRouter>
  );
}

const AuthenticatedApp = withAuthenticator(RoleRouter);

export default function App() {
  return <AuthenticatedApp />;
}
