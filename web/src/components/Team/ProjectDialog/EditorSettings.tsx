import { CSSProperties } from 'react';
import { FormLabel, FormGroup } from '@mui/material';
import { IVProjectStrings } from '../../../model';
import FontSize from '../../FontSize';
import { shallowEqual, useSelector } from 'react-redux';
import { vProjectSelector } from '../../../selector';
import { IProjectDialogState } from './projectDialogTypes';

export const EditorSettings = (props: IProjectDialogState) => {
  const { state, setState } = props;
  const t: IVProjectStrings = useSelector(vProjectSelector, shallowEqual);
  const { font, fontSize } = state;

  const handleFontSize = (fontSize: string) => {
    setState((state) => ({ ...state, fontSize: fontSize }));
  };

  const previewStyle: CSSProperties = {
    fontSize: fontSize,
    fontFamily: font,
    width: 400,
  };

  return (
    // The enclosing dialog's title already says "Editor Settings" (TT-7807).
    <FormGroup sx={{ pb: 3 }}>
      <FontSize
        label={t.fontSize}
        value={fontSize}
        font={font}
        setSize={handleFontSize}
      />
      <FormLabel>{t.preview}</FormLabel>
      <div style={previewStyle}>
        The quick, brown fox jumped over the lazy dog.
      </div>
    </FormGroup>
  );
};
