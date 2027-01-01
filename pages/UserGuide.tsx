
import React, { useState } from 'react';
import { BookOpen } from 'lucide-react';

const GUIDE_URL = '/user-guide.html';

const UserGuide: React.FC = () => {
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  if (failed) {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-4 text-center">
        <div className="p-4 bg-slate-100 dark:bg-slate-800 rounded-2xl text-slate-600 dark:text-slate-400">
          <BookOpen size={36} />
        </div>
        <div>
          <p className="font-bold text-slate-700 dark:text-slate-200 text-lg">User Guide Coming Soon</p>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-1 max-w-xs">The guide hasn't been uploaded yet. Ask your admin to add <code className="text-xs bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">user-guide.html</code> to the portal.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="-mx-8 -mt-16 lg:-mt-8 -mb-8" style={{ height: '100vh', position: 'relative' }}>
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-50 dark:bg-slate-900">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-pink-600" />
        </div>
      )}
      <iframe
        src={GUIDE_URL}
        style={{ width: '100%', height: '100%', border: 'none' }}
        title="Staff Portal Guide"
        onLoad={() => setLoading(false)}
        onError={() => { setLoading(false); setFailed(true); }}
      />
    </div>
  );
};

export default UserGuide;
