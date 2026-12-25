const demoAuth = { configured: true, user: { email: 'demo@atlas-academy.ma' }, isStaff: true, role: 'admin', isTeacher: false, loading: false, denied: false, signIn: async () => {}, signOut: () => {} };
export const AuthProvider = ({ children }) => children;
export const useAuth = () => demoAuth;
