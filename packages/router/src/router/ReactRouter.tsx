import {
  Link as ReactRouterLink,
  useLocation,
  useNavigate,
  useParams as useReactParams,
  useSearchParams as useReactSearchParams,
} from 'react-router-dom';

import { hrefToString } from '../types';
import type { Href, InputRouteParams, InputRouteParamsBlank, LinkComponent, Router } from '../types';

import { applyParamsPatch, mergeRouteAndSearchParams } from './search-params';

const noop = (): void => {
  // intentionally empty
};

export const useRouter = (): Router => {
  const location = useLocation();
  const navigate = useNavigate();
  return {
    back: () => {
      void navigate(-1);
    },
    canGoBack: () => true,
    push: (href: Href) => {
      void navigate(href, { replace: false });
    },
    navigate: (href: Href) => {
      void navigate(href, { replace: false });
    },
    replace: (href: Href) => {
      void navigate(href, { replace: true });
    },
    dismiss: (count?: number) => {
      void navigate(-1 * (count === undefined || count === 0 ? 1 : count));
    },
    dismissAll: () => {
      void navigate('/');
    },
    canDismiss: () => true,
    setParams: <T extends string = ''>(params?: T extends '' ? InputRouteParamsBlank : InputRouteParams<T>) => {
      void navigate({ search: applyParamsPatch(new URLSearchParams(location.search), params).toString() });
    },
    subscribe: (listener) => {
      listener('success');
      return noop;
    },
    onLoadState: (listener) => {
      listener('loaded');
      return noop;
    },
  };
};

export const usePathname = (): string => useLocation().pathname;

// Combine route params and search params for React Router
export const useParams = () => {
  const routeParams = useReactParams();
  const [searchParams] = useReactSearchParams();
  return mergeRouteAndSearchParams(routeParams, searchParams);
};

export const Link: LinkComponent = ({ href, replace, children, ...props }) => (
  <ReactRouterLink
    to={href}
    replace={replace}
    {...props}>
    {children}
  </ReactRouterLink>
);

Link.resolveHref = hrefToString;
