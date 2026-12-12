// Solo para el arnés local; una redirección inesperada debe fallar.
export function redirect():never{throw Error("Redirección inesperada durante la prueba sintética.");}
