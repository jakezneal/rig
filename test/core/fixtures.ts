import { parseConfig, type Config } from '../../src/core/config.ts';

export const sqdstudio = (): Config => {
    const config = parseConfig('[clients.sqdstudio]\naccount = "personal"\n');
    if ('error' in config) {
        throw new Error(config.error);
    }
    return config;
};
