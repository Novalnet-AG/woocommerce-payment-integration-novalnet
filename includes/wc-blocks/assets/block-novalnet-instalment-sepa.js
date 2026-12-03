!(function( blockRegistry, wcSettings, wpElement, i18n, htmlEntities ){
    const paymentMethodId = 'novalnet_instalment_sepa',
    paymentMethodData = wcSettings.getPaymentMethodData( paymentMethodId );
    if ( null !== paymentMethodData ) {
        const defaultTitle     = Object(i18n.__)( 'Instalment by Direct Debit SEPA', 'woocommerce-novalnet-gateway' ),
        paymentTitle           = Object(htmlEntities.decodeEntities)((paymentMethodData.title) || "") || defaultTitle,
        paymentDescription     = Object(htmlEntities.decodeEntities)((paymentMethodData.description) || ""),
        paymentObject = {
            name : paymentMethodId,
            label: Object(wpElement.createElement)((e) => {
                return novalnetPaymentElement.getPaymentMethodLabel( e.components, paymentMethodData, paymentTitle );
            }, null),
            ariaLabel: paymentTitle,
            content: Object(wpElement.createElement)((e)=>{
                const { eventRegistration, emitResponse } = e;
                const { onPaymentSetup } = eventRegistration;
                const {cartTotal, billingAddress: billingCustomer} = e.billing;
                const {company: billingCompany = ''} = billingCustomer;
                const availableCycles = paymentMethodData.settings.instalment_total_period;
                const cycles = novalnetPaymentElement.getInstalmentCycles(availableCycles, cartTotal.value).map(String);
                const [selectedCycle, setSelectedCycle] = wpElement.useState('');
                const cycle = cycles.includes(selectedCycle) ? selectedCycle : (cycles[0] || '');
                const dateOfBirth = ( 0 !== billingCompany.length && 'yes' == paymentMethodData.settings.allow_b2b ) ? null : novalnetPaymentElement.getBirthField( paymentMethodId );
                wpElement.useEffect( () => {
                    const unsubscribe = onPaymentSetup( async () => {
                        if (!cycle) {
                            return {
                                type: emitResponse.responseTypes.ERROR,
                                message: i18n.__('Select a valid instalment cycle.', 'woocommerce-novalnet-gateway'),
                            };
                        }
                        const novalnet_instalment_sepa_holder = document.getElementById( paymentMethodId + '_holder' ).value;
                        const novalnet_instalment_sepa_iban = document.getElementById( paymentMethodId + '_iban' ).value;
                        const novalnet_instalment_sepa_bic  = document.getElementById( paymentMethodId + '_bic' ).value;
                        if ( novalnet_instalment_sepa_iban.length != 0 ) {
                            const paymentMethodData = {
                                novalnet_instalment_sepa_holder,
                                novalnet_instalment_sepa_iban,
                                novalnet_instalment_sepa_bic,
                                novalnet_instalment_sepa_period: cycle
                            };
                            if ( null !== dateOfBirth ) {
                                const novalnet_instalment_sepa_dob = ( document.getElementById( paymentMethodId + '_dob' ) ) ? document.getElementById( paymentMethodId + '_dob' ).value : 0;
                                if ( novalnet_instalment_sepa_dob.length != 0 ) {
                                    paymentMethodData[ paymentMethodId + '_dob' ] = novalnet_instalment_sepa_dob;
                                }
                            }
                            return {
                                type: emitResponse.responseTypes.SUCCESS,
                                meta: {
                                    paymentMethodData,
                                },
                            };
                        }

                        return {
                            type: emitResponse.responseTypes.ERROR,
                            message: Object(i18n.__)( 'Your account details are invalid', 'woocommerce-novalnet-gateway' ),
                        };
                    } );
                    // Unsubscribes when this component is unmounted.
                    return () => {
                        unsubscribe();
                    };
                }, [
                    emitResponse.responseTypes.ERROR,
                    emitResponse.responseTypes.SUCCESS,
                    onPaymentSetup,
                    cycle,
                    billingCompany,
                ] );

                return Object(wpElement.createElement)(
                    'div',
                    null,
                    novalnetPaymentElement.getHolderField( paymentMethodId, billingCustomer ),
                    novalnetPaymentElement.getIBANField( paymentMethodId ),
                    novalnetPaymentElement.getBICField( paymentMethodId ),
                    dateOfBirth,
                    novalnetPaymentElement.getInstalmentField( paymentMethodId, availableCycles, cartTotal.value, cycle, setSelectedCycle ),
                    Object(wpElement.RawHTML)({ children: paymentDescription }),
                    wpElement.createElement(window.NovalnetBlockCcd, {checkout: e, method: paymentMethodId, cycle})
                );
            }, null),
            edit: Object(wpElement.createElement)((e)=>{
                return Object(wpElement.RawHTML)({ children: paymentDescription });
            }, null),
            canMakePayment:(e)=>{
                return true;
            },
            paymentMethodId : paymentMethodId,
            supports:{
                features: paymentMethodData.supports,
            }
        };
        blockRegistry.registerPaymentMethod( paymentObject );

    }
})( wc.wcBlocksRegistry, window.wc.wcSettings, window.wp.element, window.wp.i18n, window.wp.htmlEntities );
