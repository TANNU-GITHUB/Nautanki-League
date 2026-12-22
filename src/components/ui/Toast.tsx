import { useEffect } from 'react';
import Icon from './Icon';

export default function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 3200);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);
  return <div className="toast" role="status"><span className="toast-check"><Icon name="check" size={15} /></span>{message}</div>;
}
