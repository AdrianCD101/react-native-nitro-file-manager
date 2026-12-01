/// Native sending can outlive both the open-in menu and the JavaScript result.
enum OpenInState {
  case menu, sending, sent, finished
}
