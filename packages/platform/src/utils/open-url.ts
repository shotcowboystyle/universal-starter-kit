// fallow-ignore-next-line unused-export -- web twin of the .native file; fallow resolves `./x` to the .native variant only
export const openUrl = (url: string, target = '_blank'): void => {
  window.open(url, target, 'noopener,noreferrer');
};
