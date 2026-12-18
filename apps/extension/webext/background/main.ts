// MV3 background entry. Kept minimal: the popup does all the work and
// clears this badge when first opened.
import browser from 'webextension-polyfill';

browser.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') {
    void browser.action.setBadgeText({ text: 'new' });
  }
});
