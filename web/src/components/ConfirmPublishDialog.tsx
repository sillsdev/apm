import { useMemo, useState } from 'react';
import {
  ICardsStrings,
  IAlertStrings,
  IMediaTabStrings,
  IPlanSheetStrings,
  IPublishLevelStrings,
  IPublishToStrings,
  IPassageTypeStrings,
  ISharedStrings,
} from '../model';
import {
  Box,
  Checkbox,
  Dialog,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormHelperText,
  Radio,
  RadioGroup,
  Typography,
} from '@mui/material';
import DialogActions from '@mui/material/DialogActions';
import { shallowEqual, useSelector } from 'react-redux';
import {
  alertSelector,
  cardsSelector,
  mediaTabSelector,
  passageTypeSelector,
  planSheetSelector,
  publishLevelSelector,
  publishToSelector,
  sharedSelector,
} from '../selector';
import {
  PublishLevelEnum,
  publishDefaults,
  useOrganizedBy,
  usesBible,
} from '../crud';
import { useBibleRequiredText, useBibleSetup } from './useBibleSetup';
import BibleSetupDialog from './Team/BibleSetupDialog';
import ShowLink from '../control/ShowLink';
import { PublishDestinationEnum } from '../crud';
import { PassageTypeEnum } from '../model/passageType';
import { Akuo, Aquifer } from '../assets/brands';
import { Button } from '../control/Button';

interface IProps {
  context: 'plan' | 'media';
  isMovement?: boolean;
  current: PublishDestinationEnum[];
  sharedProject: boolean;
  hasPublishing: boolean;
  noDefaults?: boolean;
  passageType?: PassageTypeEnum;
  noResponse: () => void;
  yesResponse: (destinations: PublishDestinationEnum[]) => Promise<void>;
}

function ConfirmPublishDialog(props: IProps) {
  const {
    context,
    isMovement,
    sharedProject,
    hasPublishing,
    yesResponse,
    noResponse,
    current,
    noDefaults,
    passageType,
  } = props;

  const alertStrings: IAlertStrings = useSelector(alertSelector, shallowEqual);
  const mediaStrings: IMediaTabStrings = useSelector(
    mediaTabSelector,
    shallowEqual
  );
  const planSheetStrings: IPlanSheetStrings = useSelector(
    planSheetSelector,
    shallowEqual
  );
  const passageTypeStrings: IPassageTypeStrings = useSelector(
    passageTypeSelector,
    shallowEqual
  );
  const sharedStrings: ISharedStrings = useSelector(
    sharedSelector,
    shallowEqual
  );
  const l: IPublishLevelStrings = useSelector(
    publishLevelSelector,
    shallowEqual
  );
  const p: IPublishToStrings = useSelector(publishToSelector, shallowEqual);
  const { getOrganizedBy } = useOrganizedBy();
  const { hasBible, needsBible, setupTeam } = useBibleSetup(
    hasPublishing,
    sharedProject
  );
  const bibleRequired = useBibleRequiredText();
  const cardStrings: ICardsStrings = useSelector(cardsSelector, shallowEqual);
  // Opens by itself only for publishing rows; otherwise the warning offers a button.
  const [setupOpen, setSetupOpen] = useState(hasPublishing);
  const [open, setOpen] = useState(true);
  const [propagate, setPropagate] = useState(true);
  const [value, setValuex] = useState(
    current.length === 0 && !noDefaults
      ? publishDefaults(hasPublishing, sharedProject, hasBible)
      : current
  );
  const [doingIt, setDoingIt] = useState(false);
  const calcAkuoValue = (val: PublishDestinationEnum[]) => {
    if (val.includes(PublishDestinationEnum.AkuoBeta)) {
      return PublishLevelEnum.Beta;
    } else if (val.includes(PublishDestinationEnum.AkuoPublic)) {
      return PublishLevelEnum.Public;
    } else {
      return PublishLevelEnum.None;
    }
  };
  const [akuoValue, setAkuoValue] = useState<PublishLevelEnum>(
    calcAkuoValue(value)
  );
  const obtChosen = value.includes(PublishDestinationEnum.OBTHelps);
  const usePlanLabels = context === 'plan';
  const organizedLabel = getOrganizedBy(true);
  const organizedPluralLabel = getOrganizedBy(false);
  const isMovementRow = Boolean(isMovement);
  const dialogTitle = useMemo(() => {
    if (!usePlanLabels) return mediaStrings.publish;
    return planSheetStrings.confirmPublish.replace(
      '{0}',
      isMovementRow ? passageTypeStrings.MOVE : organizedLabel
    );
  }, [
    usePlanLabels,
    mediaStrings.publish,
    planSheetStrings.confirmPublish,
    passageTypeStrings.MOVE,
    isMovementRow,
    organizedLabel,
  ]);
  const propagateLabel = useMemo(() => {
    if (!usePlanLabels) return '';
    return planSheetStrings.propagate
      .replaceAll(
        '{0}',
        isMovementRow
          ? organizedPluralLabel.toLocaleLowerCase()
          : sharedStrings.passages.toLocaleLowerCase()
      )
      .replaceAll(
        '{1}',
        isMovementRow
          ? planSheetStrings.movement.toLocaleLowerCase()
          : organizedLabel.toLocaleLowerCase()
      );
  }, [
    usePlanLabels,
    planSheetStrings.propagate,
    planSheetStrings.movement,
    sharedStrings.passages,
    isMovementRow,
    organizedLabel,
    organizedPluralLabel,
  ]);
  const description = useMemo(() => {
    if (!usePlanLabels) return '';
    return isMovementRow
      ? planSheetStrings.confirmPublishMovement.replaceAll(
          '{0}',
          organizedPluralLabel.toLocaleLowerCase()
        )
      : planSheetStrings.confirmPublishSection.replaceAll(
          '{0}',
          organizedLabel.toLocaleLowerCase()
        );
  }, [
    usePlanLabels,
    planSheetStrings.confirmPublishMovement,
    planSheetStrings.confirmPublishSection,
    isMovementRow,
    organizedLabel,
    organizedPluralLabel,
  ]);
  const noPropagateDescription = useMemo(() => {
    if (!usePlanLabels) return '';
    return isMovementRow
      ? planSheetStrings.confirmPublishMovementNoPropagate
          .replaceAll('{0}', organizedPluralLabel.toLocaleLowerCase())
          .replaceAll('{1}', Akuo)
      : planSheetStrings.confirmPublishSectionNoPropagate.replaceAll(
          '{0}',
          organizedLabel.toLocaleLowerCase()
        );
  }, [
    usePlanLabels,
    planSheetStrings.confirmPublishMovementNoPropagate,
    planSheetStrings.confirmPublishSectionNoPropagate,
    isMovementRow,
    organizedLabel,
    organizedPluralLabel,
  ]);
  const setValue = (val: PublishDestinationEnum[]) => {
    setValuex(val);
    setAkuoValue(calcAkuoValue(val));
  };

  const handleClose = () => {
    if (noResponse !== null) {
      noResponse();
    }
    setOpen(false);
  };
  const handleNo = () => {
    if (noResponse !== null) {
      noResponse();
    }
    setOpen(false);
  };
  const handleYes = () => {
    if (yesResponse !== null && value !== current) {
      setDoingIt(true);
      if (!value.includes(PublishDestinationEnum.PublishDestinationSetByUser))
        value.push(PublishDestinationEnum.PublishDestinationSetByUser);
      if (propagate) value.push(PublishDestinationEnum.PropagateSection);
      else
        setValue([
          ...value.filter((v) => v !== PublishDestinationEnum.PropagateSection),
        ]);
      yesResponse(value).then(() => {
        setDoingIt(false);
        setOpen(false);
      });
    } else handleNo();
  };

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const akuo = Number((event.target as HTMLInputElement).value);
    if (akuo === PublishLevelEnum.Beta) {
      setValue([
        ...value.filter((v) => v !== PublishDestinationEnum.AkuoPublic),
        PublishDestinationEnum.AkuoBeta,
      ]);
    } else if (akuo === PublishLevelEnum.Public) {
      setValue([
        ...value.filter((v) => v !== PublishDestinationEnum.AkuoBeta),
        PublishDestinationEnum.AkuoPublic,
      ]);
    } else {
      setValue([
        ...value.filter(
          (v) =>
            v !== PublishDestinationEnum.AkuoBeta &&
            v !== PublishDestinationEnum.AkuoPublic
        ),
      ]);
    }
  };

  const handleCheckboxChange =
    (which: PublishDestinationEnum) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const checked = event.target.checked;
      if (checked) {
        setValue([...value, which]);
      } else {
        setValue(value.filter((v) => v !== which));
      }
    };
  const handleAkuoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const checked = event.target.checked;
    if (checked) {
      setValue([...value, PublishDestinationEnum.AkuoPublic]);
    } else {
      setValue(
        value.filter(
          (v) =>
            v !== PublishDestinationEnum.AkuoPublic &&
            v !== PublishDestinationEnum.AkuoBeta
        )
      );
    }
  };
  const handlePropagateChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const checked = event.target.checked;
    setPropagate(checked);
  };
  const AkuoRadioGroup = (showNotPublished: boolean, hasBible: boolean) => (
    <Box sx={{ p: 2, marginLeft: '30px', border: '2px grey' }}>
      <RadioGroup
        aria-labelledby="Section Publish"
        value={akuoValue}
        onChange={handleChange}
        name="radio-buttons-group"
      >
        <FormControlLabel
          value={PublishLevelEnum.Beta}
          control={<Radio />}
          label={l.beta.replace('{0}', Akuo)}
          disabled={!hasBible}
        />
        <FormHelperText sx={{ textAlign: 'center' }}>
          <ShowLink link="https://akuobible.org/?beta=true" />
        </FormHelperText>
        <FormControlLabel
          value={PublishLevelEnum.Public}
          control={<Radio />}
          label={l.public.replace('{0}', Akuo)}
          disabled={!hasBible}
        />
        {showNotPublished && (
          <FormControlLabel
            value={PublishLevelEnum.None}
            control={<Radio />}
            label={l.none}
          />
        )}
      </RadioGroup>
    </Box>
  );
  return (
    <Dialog
      open={open}
      onClose={handleClose}
      aria-labelledby="confirmPublishDlg"
      aria-describedby="confirmPublishDesc"
      disableEnforceFocus
    >
      <DialogTitle id="alertDlg">{dialogTitle}</DialogTitle>
      <DialogContent>
        <DialogContent id="alertJsx">
          {needsBible && (
            <Typography variant="h6" id="bible" color={'error'}>
              {bibleRequired}
            </Typography>
          )}
          {setupTeam && !setupOpen && (
            <Box>
              <Button id="bibleSetup" onClick={() => setSetupOpen(true)}>
                {cardStrings.publishing}
              </Button>
            </Box>
          )}
          {hasPublishing && (
            <>
              {propagateLabel && (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={propagate}
                      onChange={handlePropagateChange}
                      value={'Propagate'}
                    />
                  }
                  label={propagateLabel}
                />
              )}
              <Typography id="alertDesc">
                {propagate ? description : noPropagateDescription}
              </Typography>
            </>
          )}
          <FormControl>
            {hasPublishing && sharedProject && (
              <>
                <FormControlLabel
                  sx={{ m: 1 }}
                  control={
                    <Checkbox
                      checked={akuoValue !== PublishLevelEnum.None}
                      onChange={handleAkuoChange}
                      value={Akuo}
                      disabled={
                        !hasBible && akuoValue === PublishLevelEnum.None
                      }
                    />
                  }
                  label={Akuo}
                />
                {akuoValue !== PublishLevelEnum.None &&
                  AkuoRadioGroup(false, hasBible)}
              </>
            )}
            {!sharedProject && AkuoRadioGroup(true, hasBible)}
            {sharedProject && (
              <>
                <FormControlLabel
                  sx={{ m: 1 }}
                  control={
                    <Checkbox
                      checked={value.includes(PublishDestinationEnum.Aquifer)}
                      onChange={handleCheckboxChange(
                        PublishDestinationEnum.Aquifer
                      )}
                      value={Aquifer}
                    />
                  }
                  label={Aquifer}
                />
                <FormControlLabel
                  sx={{ m: 1 }}
                  control={
                    <Checkbox
                      checked={value.includes(
                        PublishDestinationEnum.Internalization
                      )}
                      onChange={handleCheckboxChange(
                        PublishDestinationEnum.Internalization
                      )}
                      value="Internalization"
                    />
                  }
                  label={p.Internalization}
                  disabled={passageType === PassageTypeEnum.CHAPTERNUMBER}
                />
                {hasPublishing && (
                  <FormControlLabel
                    sx={{ m: 1 }}
                    control={
                      <Checkbox
                        checked={obtChosen}
                        onChange={handleCheckboxChange(
                          PublishDestinationEnum.OBTHelps
                        )}
                        value="OBTHelps"
                        disabled={!hasBible && !obtChosen}
                      />
                    }
                    label="obthelps.org"
                  />
                )}
              </>
            )}
          </FormControl>
        </DialogContent>
        <DialogContentText id="alertDesc">
          {alertStrings.areYouSure}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button
          id="alertNo"
          onClick={handleNo}
          color="primary"
          disabled={doingIt}
        >
          {sharedStrings.cancel}
        </Button>
        <Button
          id="alertYes"
          onClick={handleYes}
          variant="contained"
          color="primary"
          disabled={
            value === current || (!hasBible && usesBible(value)) || doingIt
          }
          autoFocus
        >
          {alertStrings.yes}
        </Button>
      </DialogActions>
      {setupTeam && setupOpen && (
        <BibleSetupDialog
          team={setupTeam}
          onClose={() => setSetupOpen(false)}
        />
      )}
    </Dialog>
  );
}

export default ConfirmPublishDialog;
