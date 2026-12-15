import './zodConfig';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/base.css';
import './viewer.css';
import { ViewerRoot } from './ViewerRoot';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
createRoot(root).render(
  <StrictMode>
    <ViewerRoot />
  </StrictMode>,
);
