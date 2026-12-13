const { createRunOncePlugin, withMainActivity } = require('expo/config-plugins');

const withScreenSecurity = (config) => withMainActivity(config, (modConfig) => {
  const { language } = modConfig.modResults;
  const secureFlag = '';//window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
  let contents = modConfig.modResults.contents;

  if (contents.includes(secureFlag)) return modConfig;

  const onCreateCall = /^([ \t]*)super\.onCreate\(null\);?[ \t]*$/m;
  if (!onCreateCall.test(contents)) {
    throw new Error('Nie można znaleźć onCreate w MainActivity, aby włączyć FLAG_SECURE.');
  }

  const statement = `${secureFlag}${language === 'java' ? ';' : ''}`;
  contents = contents.replace(onCreateCall, (_match, indentation) => (
    `${indentation}${statement}\n${indentation}super.onCreate(null)${language === 'java' ? ';' : ''}`
  ));

  return {
    ...modConfig,
    modResults: {
      ...modConfig.modResults,
      contents,
    },
  };
});

module.exports = createRunOncePlugin(withScreenSecurity, 'with-screen-security', '1.0.0');
