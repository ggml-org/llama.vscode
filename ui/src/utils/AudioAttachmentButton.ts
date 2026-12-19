
import React, { useRef, useState } from 'react';

const AudioAttachmentButton: React.FC = () => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.wav')) {
      setFileName('');
      setError('Please select a WAV file.');
      event.currentTarget.value = '';
      return;
    }

    setFileName(file.name);
    setError('');
  };

};

export default AudioAttachmentButton;

// import React, { useRef, useState } from 'react';

// const AudioAttachmentButton: React.FC = () => {
//   const inputRef = useRef<HTMLInputElement>(null);
//   const [fileName, setFileName] = useState('');
//   const [error, setError] = useState('');

//   const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
//     const file = event.currentTarget.files?.[0];
//     if (!file) return;

//     if (!file.name.toLowerCase().endsWith('.wav')) {
//       setFileName('');
//       setError('Please select a WAV file.');
//       event.currentTarget.value = '';
//       return;
//     }

//     setFileName(file.name);
//     setError('');
//   };
// }