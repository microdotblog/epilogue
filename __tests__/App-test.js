/**
 * @format
 */

import 'react-native';
import { AppState } from 'react-native';
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { InAppBrowser } from 'react-native-inappbrowser-reborn';
import App from '../App';
import { keys } from '../src/Constants';
import { SignInScreen } from '../src/screens/SignInScreen';
import { WelcomeScreen } from '../src/screens/WelcomeScreen';

// Note: test renderer must be required after react-native.
import renderer from 'react-test-renderer';

const originalFetch = global.fetch;
const originalAppState = AppState.currentState;
let screen;

afterEach(async () => {
  await renderer.act(async () => screen?.unmount());
  await AsyncStorage.clear();
  global.fetch = originalFetch;
  AppState.currentState = originalAppState;
  InAppBrowser.openAuth.mockReset();
  jest.restoreAllMocks();
});

it('renders correctly', async () => {
  await renderer.act(async () => {
    screen = renderer.create(<App />);
  });
});

it.each([
  ['reader', 'An unsent draft'],
  ['another-reader', null]
])('requires sign-in again after a Bookshelves 401 and isolates drafts when signing in as %s', async (username, expectedDraft) => {
  await AsyncStorage.setItem(keys.authToken, 'revoked-token');
  await AsyncStorage.setItem(keys.lastMicroBlogTokenVerification, String(Date.now()));
  await AsyncStorage.setItem(keys.currentUsername, 'reader');
  await AsyncStorage.setItem(keys.currentBlogID, 'blog-id');
  await AsyncStorage.setItem(keys.blogCount, '1');
  await AsyncStorage.setItem(keys.currentText, 'An unsent draft');
  global.fetch = jest.fn(async (url, options) => {
    if (url === 'https://micro.blog/books/bookshelves' && options.headers.Authorization === 'Bearer revoked-token') {
      return { ok: false, status: 401 };
    }
    if (url === 'https://micro.blog/indieauth/token') return { ok: true, json: async () => ({ access_token: 'new-token' }) };
    if (url === 'https://micro.blog/account/verify') return { ok: true, json: async () => ({ token: 'new-token', username }) };
    return { ok: true, json: async () => ({ items: [] }) };
  });
  InAppBrowser.openAuth.mockImplementation(async (url, redirect) => ({
    type: 'success', url: redirect + '?code=new-code&state=' + new URL(url).searchParams.get('state')
  }));

  await renderer.act(async () => { screen = renderer.create(<App />); });
  expect(await AsyncStorage.getItem(keys.authToken)).toBeNull();
  const signIn = screen.root.findByType(SignInScreen);
  expect(signIn.props.route.params.reauthenticate).toBe(true);
  await renderer.act(async () => signIn.props.navigation.goBack());
  expect(screen.root.findAllByType(SignInScreen)).toHaveLength(1);

  await renderer.act(async () => screen.root.findByType(WelcomeScreen).props.onSignIn());
  expect(screen.root.findAllByType(SignInScreen)).toHaveLength(0);
  expect(await AsyncStorage.getItem(keys.authToken)).toBe('new-token');
  expect(await AsyncStorage.getItem(keys.currentUsername)).toBe(username);
  expect(await AsyncStorage.getItem(keys.currentText)).toBe(expectedDraft);
});

it('starts verification on returning to the foreground without waiting for it to load bookshelves', async () => {
  await AsyncStorage.setItem(keys.authToken, 'existing-token');
  await AsyncStorage.setItem(keys.currentUsername, 'reader');
  await AsyncStorage.setItem(keys.currentBlogID, 'blog-id');
  await AsyncStorage.setItem(keys.blogCount, '1');
  const listeners = [];
  AppState.currentState = 'background';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
    if (event === 'change') listeners.push(listener);
    return { remove() {} };
  });
  const verifyURL = 'https://micro.blog/account/verify';
  let completeVerification;
  global.fetch = jest.fn(async url => {
    if (url === verifyURL) return new Promise(resolve => { completeVerification = resolve; });
    return { ok: true, json: async () => ({ items: [] }) };
  });

  await renderer.act(async () => { screen = renderer.create(<App />); });
  expect(global.fetch.mock.calls.some(([url]) => url === verifyURL)).toBe(false);
  global.fetch.mockClear();
  await renderer.act(async () => {
    AppState.currentState = 'active';
    listeners.forEach(listener => listener('active'));
  });
  expect(global.fetch.mock.calls.filter(([url]) => url === verifyURL)).toHaveLength(1);
  expect(global.fetch.mock.calls.some(([url]) => url === 'https://micro.blog/books/bookshelves')).toBe(true);
  expect(await AsyncStorage.getItem(keys.authToken)).toBe('existing-token');

  await renderer.act(async () => completeVerification({ ok: true, json: async () => ({ token: 'new-token', username: 'reader' }) }));
  expect(await AsyncStorage.getItem(keys.authToken)).toBe('new-token');
});
