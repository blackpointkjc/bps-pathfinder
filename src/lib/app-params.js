import {authEntry} from './portalAuthFlow';
const isNode = typeof window === 'undefined';
const windowObj = isNode ? { localStorage: new Map() } : window;
const storage = windowObj.localStorage;

const toSnakeCase = (str) => {
	return str.replace(/([A-Z])/g, '_$1').toLowerCase();
}

const getAppParamValue = (paramName, { defaultValue = undefined, removeFromUrl = false } = {}) => {
	if (isNode) {
		return defaultValue;
	}
	const storageKey = `base44_${toSnakeCase(paramName)}`;
	const urlParams = new URLSearchParams(window.location.search);
	const searchParam = urlParams.get(paramName);
	if (removeFromUrl) {
		urlParams.delete(paramName);
		const newUrl = `${window.location.pathname}${urlParams.toString() ? `?${urlParams.toString()}` : ""
			}${window.location.hash}`;
		window.history.replaceState({}, document.title, newUrl);
	}
	if (searchParam) {
		storage.setItem(storageKey, searchParam);
		return searchParam;
	}
	if (defaultValue) {
		storage.setItem(storageKey, defaultValue);
		return defaultValue;
	}
	const storedValue = storage.getItem(storageKey);
	if (storedValue) {
		return storedValue;
	}
	return null;
}

const DEFAULT_APP_ID = "694de31c7e0f5645fb95de52";
const DEFAULT_BACKEND_URL = "https://base44.app";

const getAppParams = () => {
 const resetting=!isNode&&authEntry(window.location).mode==='reset';
 if(!isNode){for(const key of ['base44_functions_version','base44_server_url','base44_app_id'])storage.removeItem(key);
 const params=new URLSearchParams(window.location.search);let changed=false;for(const key of ['server_url','app_id','functions_version'])if(params.has(key)){params.delete(key);changed=true;}if(changed)window.history.replaceState({},document.title,window.location.pathname+(params.size?'?'+params.toString():'')+window.location.hash);}
 if(resetting)storage.removeItem('base44_from_url');
	return {
		appId: import.meta.env.VITE_BASE44_APP_ID || DEFAULT_APP_ID,
		serverUrl: import.meta.env.VITE_BASE44_BACKEND_URL || DEFAULT_BACKEND_URL,
		token: getAppParamValue("access_token", { removeFromUrl: true }),
		fromUrl: resetting?window.location.origin+'/Login':getAppParamValue("from_url", { defaultValue: window.location.href }),
		functionsVersion: undefined,
	}
}


export const appParams = {
	...getAppParams()
}
