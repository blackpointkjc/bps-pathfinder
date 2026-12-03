import { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

export const CadHeaderTarget = createContext(null);

export default function CadHeaderActions({ children, inline = false }) {
  const target = useContext(CadHeaderTarget);
  return target && !inline ? createPortal(children, target) : children;
}
