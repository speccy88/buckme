const messages = {
  signIn: ['Connectez-vous pour continuer.', 'Sign in to continue.'],
  switchAccount: ['Changez de compte pour utiliser cette fonctionnalité.', 'Switch accounts to use this feature.'],
  sameOrigin: ['Ouvrez BuckMe directement pour continuer.', 'Open BuckMe directly to continue.'],
  jsonRequired: ['Envoyez la requête au format JSON.', 'Send the request as JSON.'],
  requestTooLarge: ['Cette requête est trop volumineuse.', 'This request is too large.'],
  jsonObjectRequired: ['Envoyez un objet JSON pour continuer.', 'Send a JSON object to continue.'],
  chooseProfile: ['Choisissez un profil pour continuer.', 'Choose a profile to continue.'],
  enterPassword: ['Saisissez un mot de passe pour continuer.', 'Enter a password to continue.'],
  positiveAmount: ['Entrez un montant supérieur à zéro.', 'Enter an amount greater than zero.'],
  firstName: ['Entrez un prénom.', 'Enter a first name.'],
  lastName: ['Entrez un nom de famille ou laissez le champ vide.', 'Enter a last name or leave it blank.'],
  enterKey: ['Entrez la clé de dépôt à quatre caractères.', 'Enter the four-character deposit key.'],
  adminCredentials: ['Vérifiez votre identifiant administrateur et votre mot de passe, puis réessayez.', 'Check your admin username and password and try again.'],
  pageUnavailable: ['Cette page est indisponible.', 'This page is unavailable.'],
  openApp: ['Ouvrez l’application pour continuer.', 'Open the app to continue.'],
  invalidAddress: ['Vérifiez l’adresse, puis réessayez.', 'Check the address and try again.'],
  profileMissing: ['Choisissez un profil existant.', 'Choose an existing profile.'],
  insufficientFunds: ['Votre solde est insuffisant pour ce virement.', 'Your balance is too low for this payment.'],
  balanceLimit: ['Ce montant ferait dépasser la limite du solde.', 'This amount puts the balance over its limit.'],
  profileActivated: ['Ce profil est déjà configuré. Connectez-vous pour continuer.', 'This profile is already set up. Sign in to continue.'],
  profilePending: ['Choisissez votre mot de passe pour terminer la configuration de ce profil.', 'Set your password to finish setting up this profile.'],
  wrongPassword: ['Vérifiez votre mot de passe, puis réessayez.', 'Check your password and try again.'],
  keyUnavailable: ['Aucune clé de dépôt n’est disponible pour le moment. Réessayez.', 'A deposit key is temporarily unavailable. Try again.'],
  differentProfile: ['Choisissez un autre profil pour envoyer de l’argent.', 'Choose another profile to send money to.'],
  keyMissing: ['Vérifiez la clé de dépôt, puis réessayez.', 'Check the deposit key and try again.'],
  keyUsed: ['Cette clé de dépôt a déjà été utilisée.', 'This deposit key has already been used.'],
  unavailable: ['BuckMe est temporairement indisponible. Réessayez.', 'BuckMe is temporarily unavailable. Try again.'],
};

export class RequestError extends Error {
  constructor(status, messageKey) {
    super(messageKey);
    this.status = status;
    this.messageKey = messageKey;
  }
}

export function errorMessage(messageKey, acceptLanguage = '') {
  const useEnglish = /^en(?:[-,;\s]|$)/i.test(acceptLanguage.trim());
  const [french, english] = messages[messageKey] ?? messages.unavailable;
  return useEnglish ? english : french;
}
