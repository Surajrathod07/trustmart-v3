import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldOff, ArrowLeft } from 'lucide-react';
import { NeuCard, NeuButton } from '../components/NeumorphicUI';

interface AccessDeniedPageProps {
  title?: string;
  message?: string;
  backTo?: string;
  backLabel?: string;
}

export const AccessDeniedPage: React.FC<AccessDeniedPageProps> = ({
  title = 'Access Restricted',
  message = 'Your active role does not have permission to open this workspace. Switch to an authorized checkpoint or contact your Company Administrator.',
  backTo = '/company/auth',
  backLabel = 'Switch Role / Checkpoint',
}) => {
  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4 py-12">
      <NeuCard className="max-w-md w-full p-8 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl neu-inset flex items-center justify-center text-[#DC2626]">
          <ShieldOff className="w-6 h-6" />
        </div>
        <h1 className="font-display text-2xl font-bold text-[#1A202C]">{title}</h1>
        <p className="text-sm text-slate-600 leading-relaxed">{message}</p>
        <div className="pt-2 flex flex-wrap justify-center gap-3">
          <Link to={backTo}>
            <NeuButton variant="primary" type="button">
              {backLabel}
            </NeuButton>
          </Link>
          <Link to="/">
            <NeuButton type="button" className="inline-flex items-center gap-1.5">
              <ArrowLeft className="w-4 h-4" />
              Home
            </NeuButton>
          </Link>
        </div>
      </NeuCard>
    </div>
  );
};
